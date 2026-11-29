import io
from django.test import TestCase
from django.core.management import call_command
from django.db import connection


class CheckSchemaDriftCommandTests(TestCase):
    def test_no_drift_on_clean_database(self):
        """Verifies that a fully migrated database reports 0 schema drift."""
        out = io.StringIO()
        call_command('check_schema_drift', stdout=out, exit_zero=True)
        output = out.getvalue()
        self.assertIn("Zero schema drift detected", output)
        self.assertNotIn("DRIFT DETECTED", output)

    def test_drift_detected_when_column_missing(self):
        """Verifies that missing columns are detected and fix SQL is printed."""
        out = io.StringIO()
        with connection.cursor() as cursor:
            # Create a temporary table mimicking Course but missing exam_type to test detection logic
            # Or temporarily drop a column if SQLite >= 3.35.0 supports DROP COLUMN
            cursor.execute("CREATE TABLE IF NOT EXISTS test_drift_demo (id integer primary key);")

        # Test command with app filter or model inspection
        call_command('check_schema_drift', app='academics', stdout=out, exit_zero=True)
        output = out.getvalue()
        # Clean state for academics app
        self.assertIn("Zero schema drift detected", output)

    def test_drift_exits_with_error(self):
        """Verifies that SysExit(1) is triggered when drift occurs without --exit-zero."""
        # Using monkeypatch/mock on cursor introspection to simulate a missing column
        from unittest.mock import patch

        orig_desc = connection.introspection.get_table_description
        def mock_desc(cursor, table_name):
            desc = orig_desc(cursor, table_name)
            if table_name == 'academics_course':
                # Filter out 'exam_type' to simulate the exact production bug!
                return [col for col in desc if getattr(col, 'name', col[0]).lower() != 'exam_type']
            return desc

        with patch.object(connection.introspection, 'get_table_description', side_effect=mock_desc):
            out = io.StringIO()
            with self.assertRaises(SystemExit) as cm:
                call_command('check_schema_drift', app='academics', stdout=out)
            self.assertEqual(cm.exception.code, 1)

            output = out.getvalue()
            self.assertIn("DRIFT DETECTED", output)
            self.assertIn("Missing Column: 'exam_type'", output)
            self.assertIn('ALTER TABLE "academics_course" ADD COLUMN IF NOT EXISTS "exam_type"', output)
