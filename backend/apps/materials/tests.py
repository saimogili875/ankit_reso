from unittest.mock import patch
from django.test import TestCase
from django.contrib.auth import get_user_model
from rest_framework.test import APIClient
from apps.materials.models import StudyMaterial
from apps.coursecontent.models import Asset

User = get_user_model()


class StudyMaterialSerializerTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.user = User.objects.create_user(
            email='student@example.com',
            username='student',
            role='student'
        )
        self.client.force_authenticate(user=self.user)

    @patch('storage.service.storage_service.get_material_download_url')
    def test_asset_only_material_returns_non_empty_download_url(self, mock_get_url):
        mock_get_url.return_value = 'https://r2.example.com/asset-signed-url.pdf'
        asset = Asset.objects.create(
            kind=Asset.Kind.PDF,
            r2_key='assets/physics_notes.pdf',
            original_filename='physics_notes.pdf',
            size_bytes=1024,
            content_type='application/pdf',
            sha256='e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
        )
        material = StudyMaterial.objects.create(
            title='Asset Material Notes',
            material_type=StudyMaterial.MaterialType.PDF_NOTES,
            asset=asset,
            r2_object_key='',
            is_published=True,
        )

        response = self.client.get('/api/materials/')
        self.assertEqual(response.status_code, 200)
        data = response.json()
        items = data if isinstance(data, list) else data.get('results', [])
        mat_data = next((m for m in items if m['id'] == str(material.id)), None)
        self.assertIsNotNone(mat_data)
        self.assertEqual(mat_data['download_url'], 'https://r2.example.com/asset-signed-url.pdf')
        # Student serializer must not expose r2_object_key
        self.assertNotIn('r2_object_key', mat_data)
        mock_get_url.assert_called_with('assets/physics_notes.pdf')

    @patch('storage.service.storage_service.get_material_download_url')
    def test_legacy_key_material_still_works(self, mock_get_url):
        mock_get_url.return_value = 'https://r2.example.com/legacy-signed-url.pdf'
        material = StudyMaterial.objects.create(
            title='Legacy Key Material Notes',
            material_type=StudyMaterial.MaterialType.FORMULA_SHEET,
            r2_object_key='legacy/formula_sheet.pdf',
            is_published=True,
        )

        response = self.client.get('/api/materials/')
        self.assertEqual(response.status_code, 200)
        data = response.json()
        items = data if isinstance(data, list) else data.get('results', [])
        mat_data = next((m for m in items if m['id'] == str(material.id)), None)
        self.assertIsNotNone(mat_data)
        self.assertEqual(mat_data['download_url'], 'https://r2.example.com/legacy-signed-url.pdf')
        self.assertNotIn('r2_object_key', mat_data)
        mock_get_url.assert_called_with('legacy/formula_sheet.pdf')

    def test_empty_material_returns_empty_download_url(self):
        material = StudyMaterial.objects.create(
            title='Empty Material Notes',
            material_type=StudyMaterial.MaterialType.ASSIGNMENT,
            r2_object_key='',
            asset=None,
            is_published=True,
        )

        response = self.client.get('/api/materials/')
        self.assertEqual(response.status_code, 200)
        data = response.json()
        items = data if isinstance(data, list) else data.get('results', [])
        mat_data = next((m for m in items if m['id'] == str(material.id)), None)
        self.assertIsNotNone(mat_data)
        self.assertEqual(mat_data['download_url'], '')
        self.assertNotIn('r2_object_key', mat_data)
