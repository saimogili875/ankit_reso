import hashlib
import os
from django.core.management.base import BaseCommand
from django.db import transaction
from apps.coursecontent.models import Asset, ContentItem
from apps.materials.models import StudyMaterial


class Command(BaseCommand):
    help = "Idempotently backfill Asset records for existing legacy R2 keys on ContentItem and StudyMaterial."

    def add_arguments(self, parser):
        parser.add_argument(
            '--dry-run',
            action='store_true',
            help='Simulate asset creation without writing to database.',
        )

    def handle(self, *args, **options):
        dry_run = options.get('dry_run', False)
        self.stdout.write(self.style.NOTICE(f"[Asset Backfill] Starting asset backfill (dry-run={dry_run})..."))

        created_assets = 0
        updated_items = 0
        updated_materials = 0

        with transaction.atomic():
            # 1. Backfill ContentItem primary PDF
            items_pdf = ContentItem.objects.filter(pdf__gt='', pdf_asset__isnull=True)
            for item in items_pdf:
                key = item.pdf.strip()
                if not key:
                    continue
                filename = os.path.basename(key) or f"item_{item.id}.pdf"
                sha_hash = hashlib.sha256(key.encode('utf-8')).hexdigest()
                asset, created = Asset.objects.get_or_create(
                    r2_key=key,
                    defaults={
                        'kind': Asset.Kind.PDF,
                        'original_filename': filename,
                        'size_bytes': 0,
                        'content_type': 'application/pdf',
                        'sha256': sha_hash,
                    }
                )
                if created:
                    created_assets += 1
                if not dry_run:
                    item.pdf_asset = asset
                    item.save(update_fields=['pdf_asset'])
                updated_items += 1

            # 2. Backfill ContentItem solution PDF
            items_sol = ContentItem.objects.filter(solution_pdf__gt='', solution_pdf_asset__isnull=True)
            for item in items_sol:
                key = item.solution_pdf.strip()
                if not key:
                    continue
                filename = os.path.basename(key) or f"solution_{item.id}.pdf"
                sha_hash = hashlib.sha256(key.encode('utf-8')).hexdigest()
                asset, created = Asset.objects.get_or_create(
                    r2_key=key,
                    defaults={
                        'kind': Asset.Kind.PDF,
                        'original_filename': filename,
                        'size_bytes': 0,
                        'content_type': 'application/pdf',
                        'sha256': sha_hash,
                    }
                )
                if created:
                    created_assets += 1
                if not dry_run:
                    item.solution_pdf_asset = asset
                    item.save(update_fields=['solution_pdf_asset'])
                updated_items += 1

            # 3. Backfill StudyMaterial
            materials = StudyMaterial.objects.filter(r2_object_key__gt='', asset__isnull=True)
            for mat in materials:
                key = mat.r2_object_key.strip()
                if not key:
                    continue
                filename = os.path.basename(key) or f"material_{mat.id}.pdf"
                sha_hash = hashlib.sha256(key.encode('utf-8')).hexdigest()
                asset, created = Asset.objects.get_or_create(
                    r2_key=key,
                    defaults={
                        'kind': Asset.Kind.PDF,
                        'original_filename': filename,
                        'size_bytes': mat.file_size_bytes or 0,
                        'content_type': 'application/pdf',
                        'sha256': sha_hash,
                    }
                )
                if created:
                    created_assets += 1
                if not dry_run:
                    mat.asset = asset
                    mat.save(update_fields=['asset'])
                updated_materials += 1

            if dry_run:
                self.stdout.write(self.style.WARNING(
                    f"[Asset Backfill] DRY RUN COMPLETE: Would create {created_assets} assets, update {updated_items} content items, {updated_materials} study materials."
                ))
                transaction.set_rollback(True)
            else:
                self.stdout.write(self.style.SUCCESS(
                    f"[Asset Backfill] SUCCESS: Created {created_assets} assets, updated {updated_items} content items, {updated_materials} study materials."
                ))
