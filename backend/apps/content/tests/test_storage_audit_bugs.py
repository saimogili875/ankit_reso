from datetime import timedelta
import re
from unittest.mock import MagicMock, patch
from botocore.exceptions import ClientError

from django.core.exceptions import ImproperlyConfigured
from django.test import override_settings
from django.utils import timezone
from rest_framework import status
from rest_framework.test import APIClient, APITestCase

from apps.accounts.models import User
from apps.content.models import OrphanedStorageKey, Video
from apps.content.tasks import cleanup_orphan_uploads, retry_orphaned_storage_keys
from apps.core.apps import check_r2_public_url_in_production
from apps.coursecontent.models import Asset
from storage.service import storage_service


class StorageAuditBugTests(APITestCase):
    def setUp(self):
        self.client = APIClient()
        self.admin = User.objects.create_user(
            username='audit_admin',
            email='audit_admin@example.com',
            password='AdminPassword123!',
            role=User.Role.ADMIN,
            is_staff=True,
        )
        self.client.force_authenticate(user=self.admin)

    def test_bug001_multipart_initiate_part_complete_uses_same_key_and_502_on_failure(self):
        # 1. Initiate failure -> 502 and no Video row created
        with patch.object(storage_service.provider, 'create_multipart_upload', return_value=None):
            fail_resp = self.client.post(
                '/api/content/videos/upload/initiate/',
                {'filename': 'lecture.mp4', 'file_size': 1024 * 1024, 'title': 'Failed Video'},
                format='json',
            )
        self.assertEqual(fail_resp.status_code, status.HTTP_502_BAD_GATEWAY)
        self.assertEqual(Video.objects.count(), 0)

        # 2. Successful initiate -> part -> complete uses the exact same key
        with (
            patch.object(storage_service.provider, 'create_multipart_upload', return_value='up_123') as mock_init,
            patch.object(storage_service.provider, 'generate_presigned_part_url', return_value='https://r2.example/part1') as mock_part,
            patch.object(storage_service.provider, 'complete_multipart_upload', return_value={'Location': 'ok'}) as mock_complete,
            patch('apps.content.tasks.transcode_video_hls_task.delay') as mock_delay,
        ):
            init_resp = self.client.post(
                '/api/content/videos/upload/initiate/',
                {'filename': 'Kinematics Lecture 1.mp4', 'file_size': 20 * 1024 * 1024, 'title': 'Kinematics'},
                format='json',
            )
            self.assertEqual(init_resp.status_code, status.HTTP_200_OK)
            returned_key = init_resp.data['key']
            video_id = init_resp.data['video_id']
            self.assertRegex(returned_key, r'^originals/[0-9a-f]{32}_Kinematics_Lecture_1\.mp4$')

            init_called_key = mock_init.call_args[0][0]
            self.assertEqual(init_called_key, returned_key)

            video = Video.objects.get(id=video_id)
            self.assertEqual(video.original_key, returned_key)

            part_resp = self.client.post(
                '/api/content/videos/upload/part-url/',
                {'key': returned_key, 'upload_id': 'up_123', 'part_number': 1},
                format='json',
            )
            self.assertEqual(part_resp.status_code, status.HTTP_200_OK)
            self.assertEqual(mock_part.call_args[0][0], returned_key)

            comp_resp = self.client.post(
                '/api/content/videos/upload/complete/',
                {
                    'video_id': video_id,
                    'key': returned_key,
                    'upload_id': 'up_123',
                    'parts': [{'PartNumber': 1, 'ETag': '"etag1"'}],
                },
                format='json',
            )
            self.assertEqual(comp_resp.status_code, status.HTTP_200_OK)
            self.assertEqual(mock_complete.call_args[0][0], returned_key)
            mock_delay.assert_called_once_with(video_id)

    def test_bug002_presigned_upload_returns_signed_uuid_key_and_unique_per_call(self):
        with patch.object(
            storage_service.provider,
            'generate_presigned_url',
            side_effect=lambda key, **kw: f"https://r2.example/{key}?sig=1",
        ) as mock_presign:
            r1 = self.client.post(
                '/api/content/upload-presigned-url/',
                {'category': 'video', 'filename': 'same_lecture.mp4'},
                format='json',
            )
            r2 = self.client.post(
                '/api/content/upload-presigned-url/',
                {'category': 'video', 'filename': 'same_lecture.mp4'},
                format='json',
            )

        self.assertEqual(r1.status_code, status.HTTP_200_OK)
        self.assertEqual(r2.status_code, status.HTTP_200_OK)
        k1 = r1.data['file_key']
        k2 = r2.data['file_key']
        self.assertRegex(k1, r'^videos/[0-9a-f]{32}_same_lecture\.mp4$')
        self.assertRegex(k2, r'^videos/[0-9a-f]{32}_same_lecture\.mp4$')
        self.assertNotEqual(k1, k2)
        self.assertEqual(r1.data['upload_url'], f"https://r2.example/{k1}?sig=1")
        self.assertEqual(r2.data['upload_url'], f"https://r2.example/{k2}?sig=1")
        self.assertEqual(mock_presign.call_args_list[0][0][0], k1)
        self.assertEqual(mock_presign.call_args_list[1][0][0], k2)

    def test_bug003_video_delete_records_orphaned_keys_on_partial_errors_and_client_error(self):
        vid = Video.objects.create(
            title='Orphan Test Video',
            video_source_type=Video.VideoSourceType.CLOUD,
            status=Video.Status.READY,
            original_key='originals/uuid_orphan.mp4',
        )

        mock_client = MagicMock()
        mock_paginator = MagicMock()
        mock_paginator.paginate.return_value = [
            {'Contents': [{'Key': f'videos/{vid.id}/master.m3u8'}, {'Key': f'videos/{vid.id}/seg0.ts'}]}
        ]
        mock_client.get_paginator.return_value = mock_paginator
        # Partial Errors response from delete_objects
        mock_client.delete_objects.return_value = {
            'Deleted': [{'Key': f'videos/{vid.id}/master.m3u8'}],
            'Errors': [{'Key': f'videos/{vid.id}/seg0.ts', 'Code': 'InternalError'}],
        }
        # ClientError on original_key delete_object
        mock_client.delete_object.side_effect = ClientError(
            {'Error': {'Code': '503', 'Message': 'R2 unavailable'}}, 'DeleteObject'
        )

        with patch.object(storage_service.provider, '_get_client', return_value=mock_client):
            resp = self.client.delete(f'/api/content/videos/{vid.id}/delete/')

        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        self.assertEqual(resp.data['status'], 'deleted_with_warnings')
        self.assertIn('2 files queued for cleanup', resp.data['warning'])
        self.assertNotIn('deleted successfully', str(resp.data).lower())
        self.assertFalse(Video.objects.filter(id=vid.id).exists())

        orphans = set(OrphanedStorageKey.objects.filter(resolved=False).values_list('key', flat=True))
        self.assertEqual(orphans, {f'videos/{vid.id}/seg0.ts', 'originals/uuid_orphan.mp4'})

        # Retry task resolves when R2 succeeds
        mock_client.delete_object.side_effect = None
        mock_client.delete_object.return_value = {}
        with patch.object(storage_service.provider, '_get_client', return_value=mock_client):
            retry_orphaned_storage_keys()

        self.assertEqual(OrphanedStorageKey.objects.filter(resolved=False).count(), 0)
        self.assertEqual(OrphanedStorageKey.objects.filter(resolved=True, attempts=1).count(), 2)

    def test_bug004_abort_refuses_committed_asset_and_enforces_owner(self):
        sha = 'a' * 64
        committed = Asset.objects.create(
            kind='PDF',
            r2_key='assets/pdf/committed_live.pdf',
            original_filename='committed_live.pdf',
            size_bytes=1024,
            content_type='application/pdf',
            sha256=sha,
            uploaded_by=self.admin,
        )
        with patch.object(storage_service, 'delete_object') as mock_del:
            resp_409 = self.client.post(
                '/api/admin-panel/assets/abort/',
                {'key': committed.r2_key},
                format='json',
            )
        self.assertEqual(resp_409.status_code, status.HTTP_409_CONFLICT)
        mock_del.assert_not_called()

        # Init an uncommitted upload as self.admin
        init_resp = self.client.post(
            '/api/admin-panel/assets/init/',
            {
                'filename': 'temp.pdf',
                'content_type': 'application/pdf',
                'size_bytes': 2048,
                'kind': 'PDF',
                'sha256': 'b' * 64,
            },
            format='json',
        )
        self.assertEqual(init_resp.status_code, status.HTTP_200_OK)
        temp_key = init_resp.data['key']

        # Another admin cannot abort self.admin's upload
        other_admin = User.objects.create_user(
            username='other_admin',
            email='other_admin@example.com',
            password='AdminPassword123!',
            role=User.Role.ADMIN,
            is_staff=True,
        )
        other_client = APIClient()
        other_client.force_authenticate(user=other_admin)
        with patch.object(storage_service, 'delete_object') as mock_del:
            resp_403 = other_client.post('/api/admin-panel/assets/abort/', {'key': temp_key}, format='json')
        self.assertEqual(resp_403.status_code, status.HTTP_403_FORBIDDEN)
        mock_del.assert_not_called()

        # Original admin can abort
        with patch.object(storage_service, 'delete_object', return_value={'deleted': 1, 'failed': []}) as mock_del:
            resp_ok = self.client.post('/api/admin-panel/assets/abort/', {'key': temp_key}, format='json')
        self.assertEqual(resp_ok.status_code, status.HTTP_200_OK)
        mock_del.assert_called_once()

    def test_bug005_rejects_svg_gif_heic_and_no_mock_url_in_debug_and_finalize_checks_head(self):
        for bad_name, bad_mime in [
            ('vector.svg', 'image/svg+xml'),
            ('anim.gif', 'image/gif'),
            ('photo.heic', 'image/heic'),
            ('evil.svg', 'image/jpeg'),  # mismatched extension
        ]:
            resp = self.client.post(
                '/api/admin-panel/assets/init/',
                {
                    'filename': bad_name,
                    'content_type': bad_mime,
                    'size_bytes': 1024,
                    'kind': 'IMAGE',
                    'sha256': 'c' * 64,
                },
                format='json',
            )
            self.assertEqual(resp.status_code, status.HTTP_400_BAD_REQUEST, f"Should reject {bad_name}")

        # DEBUG=True with TESTING=False must NOT return mock-r2.adepteduverse.local
        with override_settings(DEBUG=True, TESTING=False, R2_ACCESS_KEY_ID='', R2_SECRET_ACCESS_KEY=''):
            with patch.object(storage_service.provider, 'generate_presigned_url', return_value=None):
                resp_debug = self.client.post(
                    '/api/admin-panel/assets/init/',
                    {
                        'filename': 'cover.png',
                        'content_type': 'image/png',
                        'size_bytes': 1024,
                        'kind': 'IMAGE',
                        'sha256': 'd' * 64,
                    },
                    format='json',
                )
        self.assertEqual(resp_debug.status_code, status.HTTP_503_SERVICE_UNAVAILABLE)

        # Finalize check deletes & rejects 400 when head_object ContentType mismatches
        with override_settings(TESTING=False):
            with (
                patch.object(storage_service.provider, 'head_object', return_value={'ContentLength': 1024, 'ContentType': 'image/svg+xml'}),
                patch.object(storage_service, 'delete_object', return_value={'deleted': 1, 'failed': []}) as mock_del,
            ):
                comp_resp = self.client.post(
                    '/api/admin-panel/assets/complete/',
                    {
                        'key': 'assets/image/abc_cover.png',
                        'original_filename': 'cover.png',
                        'content_type': 'image/png',
                        'size_bytes': 1024,
                        'kind': 'IMAGE',
                        'sha256': 'e' * 64,
                    },
                    format='json',
                )
        self.assertEqual(comp_resp.status_code, status.HTTP_400_BAD_REQUEST)
        mock_del.assert_called_once()
        self.assertFalse(Asset.objects.filter(sha256='e' * 64).exists())

    def test_bug006_multipart_input_validation_and_key_mismatch_rejected(self):
        # Bad part_number (0, 10001, non-int) -> 400 (never 500)
        for bad_part in (0, 10001, 'notanint'):
            r = self.client.post(
                '/api/content/videos/upload/part-url/',
                {'key': 'originals/a.mp4', 'upload_id': 'u1', 'part_number': bad_part},
                format='json',
            )
            self.assertEqual(r.status_code, status.HTTP_400_BAD_REQUEST)

        # Invalid video_id UUID -> 400
        r_bad_uuid = self.client.post(
            '/api/content/videos/upload/complete/',
            {
                'video_id': 'not-a-uuid',
                'key': 'originals/a.mp4',
                'upload_id': 'u1',
                'parts': [{'PartNumber': 1, 'ETag': '"e1"'}],
            },
            format='json',
        )
        self.assertEqual(r_bad_uuid.status_code, status.HTTP_400_BAD_REQUEST)

        # Missing video_id -> 404
        import uuid as _uuid
        r_404 = self.client.post(
            '/api/content/videos/upload/complete/',
            {
                'video_id': str(_uuid.uuid4()),
                'key': 'originals/a.mp4',
                'upload_id': 'u1',
                'parts': [{'PartNumber': 1, 'ETag': '"e1"'}],
            },
            format='json',
        )
        self.assertEqual(r_404.status_code, status.HTTP_404_NOT_FOUND)

        # Mismatched key on complete -> 400 and original_key untouched
        vid = Video.objects.create(
            title='Key Match',
            video_source_type=Video.VideoSourceType.CLOUD,
            status=Video.Status.UPLOADED,
            original_key='originals/expected.mp4',
        )
        r_mismatch = self.client.post(
            '/api/content/videos/upload/complete/',
            {
                'video_id': str(vid.id),
                'key': 'originals/tampered.mp4',
                'upload_id': 'u1',
                'parts': [{'PartNumber': 1, 'ETag': '"e1"'}],
            },
            format='json',
        )
        self.assertEqual(r_mismatch.status_code, status.HTTP_400_BAD_REQUEST)
        vid.refresh_from_db()
        self.assertEqual(vid.original_key, 'originals/expected.mp4')

    def test_multipart_abort_cleans_up_r2_and_video(self):
        self.client.force_authenticate(user=self.admin)
        vid = Video.objects.create(
            title='Abort Target',
            video_source_type=Video.VideoSourceType.CLOUD,
            status=Video.Status.UPLOADED,
            original_key='originals/abort_test.mp4',
            multipart_upload_id='up_abort_1',
        )
        with patch.object(storage_service, 'abort_multipart_upload', return_value=True) as mock_abort:
            res = self.client.post(
                '/api/content/videos/upload/abort/',
                {
                    'video_id': str(vid.id),
                    'key': 'originals/abort_test.mp4',
                    'upload_id': 'up_abort_1',
                },
                format='json',
            )
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        mock_abort.assert_called_once_with('originals/abort_test.mp4', 'up_abort_1')
        self.assertFalse(Video.objects.filter(id=vid.id).exists())

    def test_bug007_cleanup_orphan_uploads_aborts_and_removes_stale_uploaded_videos(self):
        old_vid = Video.objects.create(
            title='Abandoned 25h',
            video_source_type=Video.VideoSourceType.CLOUD,
            status=Video.Status.UPLOADED,
            original_key='originals/old.mp4',
            multipart_upload_id='up_old_1',
        )
        fresh_vid = Video.objects.create(
            title='Fresh 1h',
            video_source_type=Video.VideoSourceType.CLOUD,
            status=Video.Status.UPLOADED,
            original_key='originals/fresh.mp4',
            multipart_upload_id='up_fresh_1',
        )
        Video.objects.filter(id=old_vid.id).update(created_at=timezone.now() - timedelta(hours=25))

        with (
            patch.object(storage_service, 'abort_multipart_upload', return_value=True) as mock_abort,
            patch.object(storage_service, 'delete_object', return_value={'deleted': 1, 'failed': []}),
            patch.object(storage_service, 'delete_prefix', return_value={'deleted': 0, 'failed': []}),
        ):
            res = cleanup_orphan_uploads()

        self.assertIn('1 abandoned upload', res)
        mock_abort.assert_called_once_with('originals/old.mp4', 'up_old_1')
        self.assertFalse(Video.objects.filter(id=old_vid.id).exists())
        self.assertTrue(Video.objects.filter(id=fresh_vid.id).exists())

    def test_bug008_public_url_system_check_and_no_private_s3_fallback(self):
        with override_settings(DEBUG=False, TESTING=False, R2_PUBLIC_URL=''):
            errors = check_r2_public_url_in_production(None)
            self.assertEqual(len(errors), 1)
            self.assertEqual(errors[0].id, 'storage.E001')
            with self.assertRaises(ImproperlyConfigured):
                storage_service.get_public_url('images/test.webp')

        with override_settings(DEBUG=True, TESTING=False, R2_PUBLIC_URL=''):
            placeholder = storage_service.get_public_url('images/test.webp')
            self.assertNotIn('r2.cloudflarestorage.com', placeholder)
            self.assertEqual(placeholder, '/media/placeholder/images/test.webp')

    def test_r2_client_logs_error_once_when_public_url_empty_in_prod(self):
        import storage.r2 as r2_mod
        r2_mod._missing_public_url_logged = False
        with override_settings(DEBUG=False, TESTING=False, R2_PUBLIC_URL=''):
            with self.assertLogs('storage.r2', level='ERROR') as cm:
                r2_mod.R2StorageClient()
                r2_mod.R2StorageClient()
            self.assertEqual(len(cm.output), 1)
            self.assertIn('R2_PUBLIC_URL is empty while DEBUG=False', cm.output[0])
