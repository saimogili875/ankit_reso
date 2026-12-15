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
    Subject,
    get_or_create_academic_class,
)
from apps.accounts.models import User
from apps.questions.access import dpp_access_course_ids, resolve_root_dpp
from apps.questions.models import DPP, DPPQuestion, Question, QuestionOption


class DPPAccessControlTests(TestCase):
    def setUp(self):
        self.cls, _ = get_or_create_academic_class('Class 11 Access', slug='class-11-access', code='11ACC')
        self.subj_a = Subject.objects.create(academic_class=self.cls, name='Physics A', slug='physics-a-acc')
        self.subj_b = Subject.objects.create(academic_class=self.cls, name='Physics B', slug='physics-b-acc')
        self.chap_a = Chapter.objects.create(subject=self.subj_a, name='Kinematics A', slug='kinematics-a-acc')
        self.chap_b = Chapter.objects.create(subject=self.subj_b, name='Kinematics B', slug='kinematics-b-acc')

        self.course_a = Course.objects.create(title='Course A', slug='course-a-acc', is_published=True)
        self.course_b = Course.objects.create(title='Course B', slug='course-b-acc', is_published=True)
        self.course_c = Course.objects.create(title='Course C', slug='course-c-acc', is_published=True)

        self.student_a = User.objects.create_user(
            username='stu_a', email='stu_a@example.com', password='Password123!', role=User.Role.STUDENT
        )
        self.student_b = User.objects.create_user(
            username='stu_b', email='stu_b@example.com', password='Password123!', role=User.Role.STUDENT
        )
        self.student_none = User.objects.create_user(
            username='stu_none', email='stu_none@example.com', password='Password123!', role=User.Role.STUDENT
        )
        self.admin = User.objects.create_user(
            username='adm_acc', email='adm_acc@example.com', password='Password123!', role=User.Role.ADMIN, is_staff=True
        )

        Enrollment.objects.create(user=self.student_a, course=self.course_a, status='ACTIVE')
        Enrollment.objects.create(user=self.student_b, course=self.course_b, status='ACTIVE')

        self.q = Question.objects.create(
            subject=self.subj_a,
            chapter=self.chap_a,
            question_text='Sample Q',
            question_type=Question.QuestionType.SINGLE_CHOICE,
        )
        QuestionOption.objects.create(question=self.q, option_text='Opt 1', is_correct=True)

        self.root_dpp = DPP.objects.create(
            course=self.course_a,
            chapter=self.chap_a,
            dpp_number=1,
            title='Root DPP A',
            is_published=True,
        )
        DPPQuestion.objects.create(dpp=self.root_dpp, question=self.q, order=1, positive_marks=4, negative_marks=1)

        self.client = APIClient()

    def test_link_shared_dpp_grants_access_to_enrolled_in_target_course(self):
        link_dpp = DPP.objects.create(
            course=self.course_b,
            chapter=self.chap_b,
            dpp_number=1,
            title='Linked DPP B',
            is_published=True,
            source_dpp=self.root_dpp,
            share_mode='LINK',
        )
        # Student B opens root DPP (in Course A) and linked copy (in Course B, which has no own DPPQuestion rows)
        self.client.force_authenticate(user=self.student_b)
        res_root = self.client.get(f'/api/questions/dpps/{self.root_dpp.id}/questions/')
        self.assertEqual(res_root.status_code, status.HTTP_200_OK)
        self.assertEqual(len(res_root.data['questions']), 1)

        res_link = self.client.get(f'/api/questions/dpps/{link_dpp.id}/questions/')
        self.assertEqual(res_link.status_code, status.HTTP_200_OK)
        self.assertEqual(len(res_link.data['questions']), 1)

    def test_unenrolled_student_gets_403(self):
        self.client.force_authenticate(user=self.student_none)
        res = self.client.get(f'/api/questions/dpps/{self.root_dpp.id}/questions/')
        self.assertEqual(res.status_code, status.HTTP_403_FORBIDDEN)

    def test_copy_mode_follows_own_course_only(self):
        copy_dpp = DPP.objects.create(
            course=self.course_b,
            chapter=self.chap_b,
            dpp_number=1,
            title='Copied DPP B',
            is_published=True,
            source_dpp=self.root_dpp,
            share_mode='COPY',
        )
        # Student A (enrolled in Course A only) cannot access Course B's COPY
        self.client.force_authenticate(user=self.student_a)
        res_a = self.client.get(f'/api/questions/dpps/{copy_dpp.id}/questions/')
        self.assertEqual(res_a.status_code, status.HTTP_403_FORBIDDEN)

        # Student B (enrolled in Course B) can access Course B's COPY
        self.client.force_authenticate(user=self.student_b)
        res_b = self.client.get(f'/api/questions/dpps/{copy_dpp.id}/questions/')
        self.assertEqual(res_b.status_code, status.HTTP_200_OK)

    def test_chapter_shared_via_course_chapter_grants_access(self):
        CourseChapter.objects.create(course=self.course_b, chapter=self.chap_a)
        self.client.force_authenticate(user=self.student_b)
        res = self.client.get(f'/api/questions/dpps/{self.root_dpp.id}/questions/')
        self.assertEqual(res.status_code, status.HTTP_200_OK)

        # Chapter LINK family also grants access
        linked_chap = Chapter.objects.create(
            subject=self.subj_b,
            name='Kinematics Linked',
            slug='kinematics-linked-acc',
            source_chapter=self.chap_a,
            share_mode='LINK',
        )
        CourseChapter.objects.create(course=self.course_c, chapter=linked_chap)
        student_c = User.objects.create_user(
            username='stu_c', email='stu_c@example.com', password='Password123!', role=User.Role.STUDENT
        )
        Enrollment.objects.create(user=student_c, course=self.course_c, status='ACTIVE')
        self.client.force_authenticate(user=student_c)
        res_c = self.client.get(f'/api/questions/dpps/{self.root_dpp.id}/questions/')
        self.assertEqual(res_c.status_code, status.HTTP_200_OK)

    def test_inactive_enrollment_returns_403(self):
        inactive_user = User.objects.create_user(
            username='stu_inactive', email='stu_inact@example.com', password='Password123!', role=User.Role.STUDENT
        )
        Enrollment.objects.create(user=inactive_user, course=self.course_a, status='CANCELLED')
        self.client.force_authenticate(user=inactive_user)
        res = self.client.get(f'/api/questions/dpps/{self.root_dpp.id}/questions/')
        self.assertEqual(res.status_code, status.HTTP_403_FORBIDDEN)

    def test_admin_always_has_access(self):
        self.client.force_authenticate(user=self.admin)
        res = self.client.get(f'/api/questions/dpps/{self.root_dpp.id}/questions/')
        self.assertEqual(res.status_code, status.HTTP_200_OK)

    def test_dpp_list_view_enforces_access_and_constant_queries(self):
        # Link root_dpp into Course B, and create an inaccessible DPP in Course C
        DPP.objects.create(
            course=self.course_b,
            chapter=self.chap_b,
            dpp_number=1,
            title='Linked DPP B',
            is_published=True,
            source_dpp=self.root_dpp,
            share_mode='LINK',
        )
        chap_c = Chapter.objects.create(subject=self.subj_b, name='Chap C', slug='chap-c-acc')
        DPP.objects.create(
            course=self.course_c,
            chapter=chap_c,
            dpp_number=1,
            title='Private DPP C',
            is_published=True,
        )

        self.client.force_authenticate(user=self.student_b)
        res = self.client.get(f'/api/questions/dpps/?course={self.course_b.id}')
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        titles = {item['title'] for item in res.data['results']}
        self.assertIn('Root DPP A', titles)
        self.assertIn('Linked DPP B', titles)
        self.assertNotIn('Private DPP C', titles)

        # Measure query count before adding more DPPs
        with CaptureQueriesContext(connection) as ctx1:
            self.client.get('/api/questions/dpps/')
        count_before = len(ctx1)

        # Add 10 more DPPs in Course B
        for i in range(2, 12):
            DPP.objects.create(
                course=self.course_b,
                chapter=self.chap_b,
                dpp_number=i,
                title=f'Extra DPP {i}',
                is_published=True,
            )

        with self.assertNumQueries(count_before):
            res2 = self.client.get('/api/questions/dpps/')
        self.assertEqual(res2.status_code, status.HTTP_200_OK)

    def test_link_cycle_does_not_hang(self):
        dpp_b = DPP.objects.create(
            course=self.course_b,
            chapter=self.chap_b,
            dpp_number=1,
            title='Cycle B',
            is_published=True,
            source_dpp=self.root_dpp,
            share_mode='LINK',
        )
        # Introduce cycle: root_dpp -> dpp_b -> root_dpp
        self.root_dpp.source_dpp = dpp_b
        self.root_dpp.share_mode = 'LINK'
        self.root_dpp.save(update_fields=['source_dpp', 'share_mode'])

        root = resolve_root_dpp(self.root_dpp)
        self.assertIn(root.pk, {self.root_dpp.pk, dpp_b.pk})
        course_ids = dpp_access_course_ids(self.root_dpp)
        self.assertEqual(course_ids, {self.course_a.id, self.course_b.id})

        self.client.force_authenticate(user=self.student_b)
        res = self.client.get(f'/api/questions/dpps/{self.root_dpp.id}/questions/')
        self.assertEqual(res.status_code, status.HTTP_200_OK)
