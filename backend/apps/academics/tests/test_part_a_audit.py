from django.contrib.auth import get_user_model
from django.test import TestCase
from django.test.utils import CaptureQueriesContext
from django.db import connection
from rest_framework import status
from rest_framework.test import APIClient

from apps.academics.models import (
    Chapter,
    Course,
    CourseChapter,
    Enrollment,
    Lecture,
    Subject,
    get_or_create_academic_class,
)
from apps.content.models import Video
from apps.coursecontent.models import Asset, ContentItem, CourseSection
from apps.questions.models import DPP, DPPQuestion, Question

User = get_user_model()


class PartAAuditFixesTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.admin = User.objects.create_superuser(
            username='audit_admin',
            email='audit_admin@example.com',
            password='Password123!',
            role=User.Role.ADMIN,
        )
        self.cls11, _ = get_or_create_academic_class('Class 11', slug='class-11', code='11')
        self.subj = Subject.objects.create(academic_class=self.cls11, name='Audit Physics', slug='audit-physics')
        self.chap = Chapter.objects.create(subject=self.subj, name='Audit Kinematics', slug='audit-kinematics')

        self.src_course = Course.objects.create(title='Audit Source Course', slug='audit-src', price=100, is_published=True)
        self.src_course.classes.add(self.cls11)
        self.src_course.subjects.add(self.subj)
        CourseChapter.objects.create(course=self.src_course, chapter=self.chap, order=1)

        self.tgt_course = Course.objects.create(title='Audit Target Course', slug='audit-tgt', price=100, is_published=True)
        self.tgt_course.classes.add(self.cls11)
        self.tgt_course.subjects.add(self.subj)
        CourseChapter.objects.create(course=self.tgt_course, chapter=self.chap, order=1)

        self.pdf_asset = Asset.objects.create(
            kind=Asset.Kind.PDF,
            r2_key='courses/modules/audit.pdf',
            original_filename='audit.pdf',
            size_bytes=1024,
            content_type='application/pdf',
            sha256='7' * 64,
        )
        mod_sec = CourseSection.objects.create(course=self.src_course, section_type='MODULES', title='Modules', is_published=True)
        self.src_item = ContentItem.objects.create(
            course=self.src_course,
            section=mod_sec,
            subject=self.subj,
            chapter=self.chap,
            title='Shared Module PDF',
            pdf_asset=self.pdf_asset,
            is_published=True,
        )
        self.video = Video.objects.create(
            title='Kinematics Video',
            video_source_type=Video.VideoSourceType.YOUTUBE,
            youtube_video_id='dQw4w9WgXcQ',
            status=Video.Status.READY,
            is_published=True,
        )
        self.src_lec = Lecture.objects.create(
            course=self.src_course, chapter=self.chap, lecture_number=1, title='Kinematics L1', video=self.video, is_published=True
        )
        q = Question.objects.create(subject=self.subj, chapter=self.chap, question_text='Sample?', difficulty='EASY')
        self.src_dpp = DPP.objects.create(course=self.src_course, chapter=self.chap, dpp_number=1, title='Kinematics DPP', is_published=True)
        DPPQuestion.objects.create(dpp=self.src_dpp, question=q, order=1)

    def test_reuse_content_across_courses_without_file_duplication(self):
        self.client.force_authenticate(user=self.admin)

        res_mod = self.client.post(
            f'/api/admin-panel/courses/{self.tgt_course.id}/reuse-content/',
            {
                'kind': 'MODULES',
                'source_id': str(self.src_item.id),
                'target_chapter_id': str(self.chap.id),
                'mode': 'LINK',
            },
            format='json',
        )
        self.assertEqual(res_mod.status_code, status.HTTP_201_CREATED)
        cloned_item = ContentItem.objects.get(id=res_mod.data['id'])
        self.assertEqual(cloned_item.pdf_asset_id, self.pdf_asset.id)
        self.assertEqual(cloned_item.source_item_id, self.src_item.id)
        self.assertEqual(Asset.objects.filter(r2_key='courses/modules/audit.pdf').count(), 1)

        res_lec = self.client.post(
            f'/api/admin-panel/courses/{self.tgt_course.id}/reuse-content/',
            {
                'kind': 'LECTURES',
                'source_id': str(self.src_lec.id),
                'target_chapter_id': str(self.chap.id),
                'mode': 'LINK',
            },
            format='json',
        )
        self.assertEqual(res_lec.status_code, status.HTTP_201_CREATED)
        self.assertEqual(Lecture.objects.get(id=res_lec.data['id']).video_id, self.video.id)

        res_dpp = self.client.post(
            f'/api/admin-panel/courses/{self.tgt_course.id}/reuse-content/',
            {
                'kind': 'DPP',
                'source_id': str(self.src_dpp.id),
                'target_chapter_id': str(self.chap.id),
                'mode': 'COPY',
            },
            format='json',
        )
        self.assertEqual(res_dpp.status_code, status.HTTP_201_CREATED)
        self.assertEqual(DPP.objects.get(id=res_dpp.data['id']).dpp_questions.count(), 1)

    def test_constant_query_counts_across_audit_endpoints(self):
        self.client.force_authenticate(user=self.admin)

        for idx in range(5):
            st = User.objects.create_user(
                username=f'n1_stu_{idx}', email=f'n1_stu_{idx}@example.com', password='Password123!', role=User.Role.STUDENT
            )
            Enrollment.objects.create(user=st, course=self.src_course, status='ACTIVE')
            Question.objects.create(subject=self.subj, chapter=self.chap, question_text=f'Q {idx}', difficulty='EASY')

        # 1. Admin Students List stays constant (subqueries + prefetch, zero N+1)
        with CaptureQueriesContext(connection) as ctx_students:
            res_s = self.client.get('/api/admin-panel/students/')
        self.assertEqual(res_s.status_code, status.HTTP_200_OK)
        self.assertLessEqual(len(ctx_students), 8)

        # 2. Course List stays constant
        with CaptureQueriesContext(connection) as ctx_courses:
            res_c = self.client.get('/api/courses/')
        self.assertEqual(res_c.status_code, status.HTTP_200_OK)
        self.assertLessEqual(len(ctx_courses), 12)

        # 3. Course Tree stays constant
        with CaptureQueriesContext(connection) as ctx_tree:
            res_t = self.client.get(f'/api/admin-panel/courses/{self.src_course.id}/tree/')
        self.assertEqual(res_t.status_code, status.HTTP_200_OK)
        self.assertLessEqual(len(ctx_tree), 12)

        # 4. Question Bank stays constant
        with CaptureQueriesContext(connection) as ctx_q:
            res_q = self.client.get('/api/admin-panel/questions/')
        self.assertEqual(res_q.status_code, status.HTTP_200_OK)
        self.assertLessEqual(len(ctx_q), 10)
