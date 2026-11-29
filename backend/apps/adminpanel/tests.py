from django.urls import reverse
from unittest.mock import patch
import io
from PIL import Image
from django.core.files.uploadedfile import SimpleUploadedFile
from django.conf import settings
from rest_framework import status
from rest_framework.test import APITestCase
from apps.core.exceptions import R2StorageNotConfiguredError
from apps.accounts.models import User
from apps.academics.models import (
    Exam, Subject, Category, Chapter, Lecture, AcademicClass,
    Course, CourseFeature, CourseAddon, Enrollment
)
from apps.content.models import Video, LandingBanner, LandingBannerSettings, ScheduleEvent
from apps.questions.models import Question, QuestionOption, DPP, DPPQuestion
from apps.books.models import BookProduct, BookOrder
from apps.tests.models import Test, TestAttempt, TestQuestion
from apps.coursecontent.models import CourseSection, ContentItem
from apps.payments.models import Payment
from django.utils import timezone
from datetime import timedelta


class AdminPanelSecurityAndCrudTests(APITestCase):
    def setUp(self):
        # Student user
        self.student = User.objects.create_user(
            username='student_test',
            email='student_test@example.com',
            password='Password123!',
            role=User.Role.STUDENT
        )
        # Admin user
        self.admin = User.objects.create_user(
            username='admin_test',
            email='admin_test@example.com',
            password='AdminPassword123!',
            role=User.Role.ADMIN,
            is_staff=True
        )

        # Academics fixtures
        self.subject = Subject.objects.create(name='Physics', slug='physics')
        self.category = Category.objects.create(subject=self.subject, name='Mechanics', slug='mechanics')
        self.academic_class = AcademicClass.objects.create(name='Class 11', slug='class-11', code='11')
        self.chapter = Chapter.objects.create(
            category=self.category,
            academic_class=self.academic_class,
            name='Kinematics',
            slug='kinematics',
            order=1
        )
        self.lecture = Lecture.objects.create(
            chapter=self.chapter,
            lecture_number=1,
            title='Intro to Motion',
            duration_seconds=1200
        )
        self.exam = Exam.objects.create(name='JEE Main', slug='jee-main')

    def test_anonymous_and_student_blocked_on_admin_endpoints(self):
        endpoints = [
            reverse('admin-overview'),
            reverse('admin-overview-trends'),
            reverse('admin-options'),
            reverse('admin-questions-list'),
            reverse('admin-chapters-list'),
            reverse('admin-lectures-list'),
            reverse('admin-videos-list'),
            reverse('admin-dpps-list'),
        ]

        # 1. Anonymous requests
        for ep in endpoints:
            res = self.client.get(ep)
            self.assertIn(res.status_code, [status.HTTP_401_UNAUTHORIZED, status.HTTP_403_FORBIDDEN], f"Anonymous allowed on {ep}")

        # 2. Student requests
        self.client.force_authenticate(user=self.student)
        for ep in endpoints:
            res = self.client.get(ep)
            self.assertEqual(res.status_code, status.HTTP_403_FORBIDDEN, f"Student allowed on {ep}")

    def test_admin_access_overview_and_options(self):
        self.client.force_authenticate(user=self.admin)
        res_overview = self.client.get(reverse('admin-overview'))
        self.assertEqual(res_overview.status_code, status.HTTP_200_OK)
        self.assertIn('questions_count', res_overview.data)
        self.assertIn('students_count', res_overview.data)

        res_options = self.client.get(reverse('admin-options'))
        self.assertEqual(res_options.status_code, status.HTTP_200_OK)
        self.assertIn('subjects', res_options.data)
        self.assertIn('chapters', res_options.data)

    def test_admin_create_single_choice_question(self):
        self.client.force_authenticate(user=self.admin)
        url = reverse('admin-questions-list')
        payload = {
            'chapter': self.chapter.id,
            'question_text': 'What is the SI unit of acceleration?',
            'question_type': 'SINGLE',
            'difficulty': 'EASY',
            'options': [
                {'option_text': 'm/s', 'is_correct': False},
                {'option_text': 'm/s^2', 'is_correct': True},
                {'option_text': 'km/h', 'is_correct': False},
            ],
            'pyq_exam': self.exam.id,
            'pyq_year': 2024,
            'pyq_shift_or_paper': 'Shift 1',
        }
        res = self.client.post(url, payload, format='json')
        self.assertEqual(res.status_code, status.HTTP_201_CREATED)
        self.assertEqual(res.data['subject'], self.subject.id)  # Auto-derived subject
        self.assertEqual(len(res.data['options']), 3)
        self.assertEqual(res.data['pyq_meta']['year'], 2024)

    def test_admin_create_multiple_choice_question(self):
        self.client.force_authenticate(user=self.admin)
        url = reverse('admin-questions-list')
        payload = {
            'chapter': self.chapter.id,
            'question_text': 'Which of the following are vector quantities?',
            'question_type': 'MULTIPLE',
            'difficulty': 'MEDIUM',
            'options': [
                {'option_text': 'Velocity', 'is_correct': True},
                {'option_text': 'Acceleration', 'is_correct': True},
                {'option_text': 'Speed', 'is_correct': False},
            ]
        }
        res = self.client.post(url, payload, format='json')
        self.assertEqual(res.status_code, status.HTTP_201_CREATED)
        correct = [opt for opt in res.data['options'] if opt['is_correct']]
        self.assertEqual(len(correct), 2)

    def test_admin_create_numerical_question(self):
        self.client.force_authenticate(user=self.admin)
        url = reverse('admin-questions-list')
        payload = {
            'chapter': self.chapter.id,
            'question_text': 'Calculate displacement when v=5m/s and t=4s (in meters):',
            'question_type': 'NUMERICAL',
            'difficulty': 'EASY',
            'options': [
                {'option_text': '20', 'is_correct': True}
            ]
        }
        res = self.client.post(url, payload, format='json')
        self.assertEqual(res.status_code, status.HTTP_201_CREATED)
        self.assertEqual(len(res.data['options']), 1)
        self.assertEqual(res.data['options'][0]['option_text'], '20')

    def test_invalid_option_rules_return_400(self):
        self.client.force_authenticate(user=self.admin)
        url = reverse('admin-questions-list')

        # 1. Single choice with 2 correct answers -> must fail
        res1 = self.client.post(url, {
            'chapter': self.chapter.id,
            'question_text': 'Bad single choice',
            'question_type': 'SINGLE',
            'options': [
                {'option_text': 'A', 'is_correct': True},
                {'option_text': 'B', 'is_correct': True},
            ]
        }, format='json')
        self.assertEqual(res1.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn('options', res1.data)

        # 2. Single choice with 0 correct answers -> must fail
        res2 = self.client.post(url, {
            'chapter': self.chapter.id,
            'question_text': 'No correct single choice',
            'question_type': 'SINGLE',
            'options': [
                {'option_text': 'A', 'is_correct': False},
                {'option_text': 'B', 'is_correct': False},
            ]
        }, format='json')
        self.assertEqual(res2.status_code, status.HTTP_400_BAD_REQUEST)

        # 3. Multiple choice with 0 correct answers -> must fail
        res3 = self.client.post(url, {
            'chapter': self.chapter.id,
            'question_text': 'No correct multi choice',
            'question_type': 'MULTIPLE',
            'options': [
                {'option_text': 'A', 'is_correct': False},
                {'option_text': 'B', 'is_correct': False},
            ]
        }, format='json')
        self.assertEqual(res3.status_code, status.HTTP_400_BAD_REQUEST)

        # 4. Numerical with > 1 option -> must fail
        res4 = self.client.post(url, {
            'chapter': self.chapter.id,
            'question_text': 'Bad numerical',
            'question_type': 'NUMERICAL',
            'options': [
                {'option_text': '10', 'is_correct': True},
                {'option_text': '20', 'is_correct': False},
            ]
        }, format='json')
        self.assertEqual(res4.status_code, status.HTTP_400_BAD_REQUEST)

        # 5. Empty question text -> must fail
        res5 = self.client.post(url, {
            'chapter': self.chapter.id,
            'question_text': '   ',
            'question_type': 'NUMERICAL',
            'options': [{'option_text': '10', 'is_correct': True}]
        }, format='json')
        self.assertEqual(res5.status_code, status.HTTP_400_BAD_REQUEST)

    def test_youtube_url_parsing_extracts_11_char_id(self):
        self.client.force_authenticate(user=self.admin)
        url = reverse('admin-videos-list')

        # Test full youtube URL formats
        urls_to_test = [
            'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
            'https://youtu.be/dQw4w9WgXcQ?si=abcdef',
            'https://www.youtube.com/embed/dQw4w9WgXcQ',
            'dQw4w9WgXcQ'
        ]

        for yt_input in urls_to_test:
            res = self.client.post(url, {
                'lecture': self.lecture.id,
                'title': f'Video for {yt_input[:20]}',
                'video_source_type': 'YOUTUBE',
                'youtube_video_id': yt_input,
                'duration_seconds': 600
            })
            self.assertEqual(res.status_code, status.HTTP_201_CREATED, f"Failed on URL {yt_input}")
            self.assertEqual(res.data['youtube_video_id'], 'dQw4w9WgXcQ')

    def test_dpp_creation_with_ordered_questions(self):
        self.client.force_authenticate(user=self.admin)
        # Create 3 questions
        q1 = Question.objects.create(chapter=self.chapter, question_text='Q1', question_type='SINGLE')
        q2 = Question.objects.create(chapter=self.chapter, question_text='Q2', question_type='SINGLE')
        q3 = Question.objects.create(chapter=self.chapter, question_text='Q3', question_type='SINGLE')

        url = reverse('admin-dpps-list')
        res = self.client.post(url, {
            'chapter': self.chapter.id,
            'dpp_number': 1,
            'title': 'Kinematics Practice Set 1',
            'duration_minutes': 30,
            'question_ids': [q3.id, q1.id, q2.id],
            'positive_marks': 4,
            'negative_marks': 1
        }, format='json')

        self.assertEqual(res.status_code, status.HTTP_201_CREATED)
        dpp_id = res.data['id']
        entries = DPPQuestion.objects.filter(dpp_id=dpp_id).order_by('order')
        self.assertEqual(entries.count(), 3)
        self.assertEqual(entries[0].question_id, q3.id)
        self.assertEqual(entries[0].order, 1)
        self.assertEqual(entries[1].question_id, q1.id)
        self.assertEqual(entries[1].order, 2)
        self.assertEqual(entries[2].question_id, q2.id)
        self.assertEqual(entries[2].order, 3)

    def test_dpp_creation_fails_with_invalid_question_id(self):
        self.client.force_authenticate(user=self.admin)
        url = reverse('admin-dpps-list')
        res = self.client.post(url, {
            'chapter': self.chapter.id,
            'dpp_number': 2,
            'title': 'Bad DPP',
            'question_ids': ['00000000-0000-0000-0000-000000000000']
        }, format='json')
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn('question_ids', res.data)

    def test_upload_presigned_url_security_and_validation(self):
        url = reverse('upload-presigned-url')

        # 1. Anonymous blocked
        res_anon = self.client.post(url, {'category': 'video', 'filename': 'lecture1.mp4'})
        self.assertIn(res_anon.status_code, [status.HTTP_401_UNAUTHORIZED, status.HTTP_403_FORBIDDEN])

        # 2. Student blocked
        self.client.force_authenticate(user=self.student)
        res_student = self.client.post(url, {'category': 'video', 'filename': 'lecture1.mp4'})
        self.assertEqual(res_student.status_code, status.HTTP_403_FORBIDDEN)

        # 3. Admin allowed with valid category & filename
        self.client.force_authenticate(user=self.admin)
        res_admin = self.client.post(url, {'category': 'video', 'filename': '../../etc/passwd.mp4'})
        self.assertEqual(res_admin.status_code, status.HTTP_200_OK)
        # Verify path traversal stripped
        self.assertNotIn('../', res_admin.data['file_key'])
        self.assertEqual(res_admin.data['category'], 'video')

        # 4. Invalid category rejected
        res_invalid_cat = self.client.post(url, {'category': 'hacked_category', 'filename': 'test.mp4'})
        self.assertEqual(res_invalid_cat.status_code, status.HTTP_400_BAD_REQUEST)

    def test_login_throttling(self):
        # Trigger 10 allowed requests, 11th should be 429
        url = reverse('login')
        for _ in range(10):
            self.client.post(url, {'email': 'test@example.com', 'password': 'wrong'})

        # 11th request within same minute from same IP
        res_throttled = self.client.post(url, {'email': 'test@example.com', 'password': 'wrong'})
        self.assertEqual(res_throttled.status_code, status.HTTP_429_TOO_MANY_REQUESTS)

    def test_landing_banners_admin_crud_and_public_filtering(self):
        # 1. Admin creates a scheduled banner in the future
        self.client.force_authenticate(user=self.admin)
        future_time = timezone.now() + timedelta(days=2)
        res_create = self.client.post(reverse('admin-landing-banners-list'), {
            'title': 'Future JEE Seminar',
            'caption': 'Live webinar with Ankit Sir',
            'image_url': 'https://example.com/banner.jpg',
            'link_url': 'https://example.com/join',
            'show_from': future_time.isoformat(),
            'order': 1,
            'is_active': True,
        }, format='json')
        self.assertEqual(res_create.status_code, status.HTTP_201_CREATED)
        future_banner_id = res_create.data['id']

        # 2. Admin creates a currently active banner
        now_time = timezone.now()
        res_create2 = self.client.post(reverse('admin-landing-banners-list'), {
            'title': 'Admissions Open 2025-26',
            'caption': 'Class 11 & 12 Evening Course',
            'image_url': 'https://example.com/active.jpg',
            'link_url': 'https://example.com/enroll',
            'show_from': (now_time - timedelta(days=1)).isoformat(),
            'show_until': (now_time + timedelta(days=30)).isoformat(),
            'order': 0,
            'is_active': True,
        }, format='json')
        self.assertEqual(res_create2.status_code, status.HTTP_201_CREATED)

        # 3. Public endpoint GET /api/content/landing-banners/ returns ONLY currently active banners
        self.client.logout()
        res_public = self.client.get(reverse('landing-banners'))
        self.assertEqual(res_public.status_code, status.HTTP_200_OK)
        self.assertEqual(res_public.data['display_count'], 1)
        public_titles = [b['title'] for b in res_public.data['banners']]
        self.assertIn('Admissions Open 2025-26', public_titles)
        self.assertNotIn('Future JEE Seminar', public_titles)

        # 4. Admin updates landing-banner-settings display_count to 2
        self.client.force_authenticate(user=self.admin)
        res_settings = self.client.put(reverse('admin-landing-banner-settings'), {
            'display_count': 2
        }, format='json')
        self.assertEqual(res_settings.status_code, status.HTTP_200_OK)
        self.assertEqual(res_settings.data['display_count'], 2)

        # Public endpoint now reflects display_count = 2
        self.client.logout()
        res_public2 = self.client.get(reverse('landing-banners'))
        self.assertEqual(res_public2.data['display_count'], 2)

    def test_overview_trends_data(self):
        from apps.payments.models import Payment
        self.client.force_authenticate(user=self.admin)
        # Create a paid payment
        Payment.objects.create(
            user=self.student,
            amount_paise=499900,
            status=Payment.Status.PAID,
            razorpay_order_id='order_trends_test_1',
            razorpay_payment_id='pay_trends_test_1',
        )

        res = self.client.get(reverse('admin-overview-trends'))
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        self.assertEqual(len(res.data['trends']), 30)
        self.assertGreaterEqual(res.data['total_signups_30d'], 1)
        self.assertEqual(res.data['total_payments_count_30d'], 1)
        self.assertEqual(res.data['total_revenue_30d'], 4999.0)

    def test_chatbot_endpoint_responses(self):
        # 1. Chatbot handles course timing query via keyword fallback
        res1 = self.client.post(reverse('chatbot'), {
            'message': 'What are the class timings and schedule?',
            'history': []
        }, format='json')
        self.assertEqual(res1.status_code, status.HTTP_200_OK)
        self.assertIn('reply', res1.data)
        self.assertIn('6:30 PM', res1.data['reply'])

        # 2. Chatbot handles fee query without inventing fees (directs to WhatsApp)
        res2 = self.client.post(reverse('chatbot'), {
            'message': 'What is the fee for dropper course?',
            'history': []
        }, format='json')
        self.assertEqual(res2.status_code, status.HTTP_200_OK)
        self.assertIn('WhatsApp at +91 93825 57693', res2.data['reply'])

        # 3. Empty message returns 400
        res3 = self.client.post(reverse('chatbot'), {'message': ''}, format='json')
        self.assertEqual(res3.status_code, status.HTTP_400_BAD_REQUEST)

        # 4. Chatbot with mocked Anthropic API response
        from unittest.mock import patch, MagicMock
        mock_response = MagicMock()
        mock_response.read.return_value = b'{"content": [{"type": "text", "text": "Hello from Swecha powered by Claude!"}]}'
        mock_response.__enter__.return_value = mock_response

        with patch('os.environ.get') as mock_env, patch('urllib.request.urlopen', return_value=mock_response):
            mock_env.side_effect = lambda k, default='': 'test-key' if k == 'ANTHROPIC_API_KEY' else default
            from apps.content.chatbot_service import generate_chatbot_response
            reply = generate_chatbot_response('Hello', [])
            self.assertEqual(reply, 'Hello from Swecha powered by Claude!')

    def test_delete_course_with_all_relations(self):
        """
        Verify deleting a course with enrollments, payments, schedule events,
        features, add-ons, and tests succeeds cleanly via the Admin API without 500 error.
        """
        import uuid
        from django.utils import timezone
        from apps.academics.models import Course, Enrollment, CourseFeature, CourseAddon
        from apps.payments.models import Payment, Entitlement
        from apps.content.models import ScheduleEvent
        from apps.tests.models import Test

        self.client.force_authenticate(user=self.admin)
        course = Course.objects.create(
            title="Complete Deletion Target Course",
            slug=f"del-target-{uuid.uuid4().hex[:6]}",
            price=1999
        )

        # 1. Feature & Addon
        CourseFeature.objects.create(course=course, text="Comprehensive curriculum", order=1)
        addon = CourseAddon.objects.create(course=course, title="Specialized Test Series", price=499)

        # 2. Enrollment
        Enrollment.objects.create(user=self.student, course=course, status="ACTIVE")

        # 3. Payment & Entitlement
        payment = Payment.objects.create(
            user=self.student,
            course=course,
            amount_paise=199900,
            status=Payment.Status.PAID,
            razorpay_order_id=f"order_{uuid.uuid4().hex[:12]}",
            razorpay_payment_id=f"pay_{uuid.uuid4().hex[:12]}"
        )
        Entitlement.objects.create(user=self.student, payment=payment, course=course, course_addon=addon)

        # 4. Schedule Event
        now = timezone.now()
        ScheduleEvent.objects.create(
            course=course,
            title="Doubt Clearing Live Session",
            start_time=now,
            end_time=now + timezone.timedelta(hours=1)
        )

        # 5. Test
        Test.objects.create(title="Weekly Exam", course=course, total_marks=100)

        # 6. Student profile last_selected_course_id
        if hasattr(self.student, 'profile') and self.student.profile:
            self.student.profile.last_selected_course_id = course.id
            self.student.profile.save()

        # Delete course via admin endpoint
        res = self.client.delete(f'/api/admin-panel/courses/{course.id}/')
        self.assertEqual(res.status_code, status.HTTP_204_NO_CONTENT)

        # Confirm course is gone
        self.assertFalse(Course.objects.filter(id=course.id).exists())

    def test_course_creation_auto_generates_unique_slug_and_validates_title(self):
        self.client.force_authenticate(user=self.admin)

        # 1. Create course without slug
        payload_1 = {
            'title': 'Pinnacle JEE Batch 2026',
            'description': 'Advanced training for top rankers',
            'price': 4999,
            'status': 'PUBLISHED'
        }
        res_1 = self.client.post('/api/admin-panel/courses/', payload_1)
        self.assertEqual(res_1.status_code, status.HTTP_201_CREATED)
        self.assertEqual(res_1.data['slug'], 'pinnacle-jee-batch-2026')

        # 2. Duplicate title (case-insensitive with whitespace) should be blocked with 400
        payload_dup = {
            'title': '   pinnacle jee batch 2026   ',
            'price': 4999
        }
        res_dup = self.client.post('/api/admin-panel/courses/', payload_dup)
        self.assertEqual(res_dup.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn('A course with this title already exists.', str(res_dup.data))

        # 3. Create another course that would collide on slug if not handled
        # Manually create another course with a different title but pre-occupy a colliding slug
        Course.objects.create(title='Other Course', slug='pinnacle-jee-batch-2027', price=0)
        payload_3 = {
            'title': 'Pinnacle JEE Batch 2027',
            'price': 5999
        }
        res_3 = self.client.post('/api/admin-panel/courses/', payload_3)
        self.assertEqual(res_3.status_code, status.HTTP_201_CREATED)
        self.assertEqual(res_3.data['slug'], 'pinnacle-jee-batch-2027-2')

        # 4. Updating the first course with the same title should succeed (excluding self)
        course_1_id = res_1.data['id']
        patch_res = self.client.patch(f'/api/admin-panel/courses/{course_1_id}/', {
            'title': 'Pinnacle JEE Batch 2026',
            'description': 'Updated description'
        })
        self.assertEqual(patch_res.status_code, status.HTTP_200_OK)
        self.assertEqual(patch_res.data['description'], 'Updated description')

    def test_delete_book_with_orders_returns_409(self):
        self.client.force_authenticate(user=self.admin)
        book = BookProduct.objects.create(
            slug='physics-handbook',
            title='Physics Handbook',
            digital_price=299,
            hardcopy_price=499,
            is_published=True
        )
        BookOrder.objects.create(
            user=self.student,
            product=book,
            format='DIGITAL',
            buyer_name='Student User',
            buyer_phone='9876543210',
            buyer_email='student@example.com',
            base_amount=299,
            gst_amount=53.82,
            total_amount_paise=35282,
            razorpay_order_id='order_del_test_1',
            status='PAID'
        )

        res = self.client.delete(f'/api/admin/books/products/{book.id}/')
        self.assertEqual(res.status_code, status.HTTP_409_CONFLICT)
        self.assertIn('This book has 1 order(s). Unpublish it instead.', res.data.get('detail', ''))
        self.assertEqual(res.data.get('action'), 'unpublish')

    def test_delete_book_without_orders_returns_204(self):
        self.client.force_authenticate(user=self.admin)
        book = BookProduct.objects.create(
            slug='chemistry-handbook',
            title='Chemistry Handbook',
            digital_price=199,
            is_published=True
        )
        res = self.client.delete(f'/api/admin/books/products/{book.id}/')
        self.assertEqual(res.status_code, status.HTTP_204_NO_CONTENT)
        self.assertFalse(BookProduct.objects.filter(id=book.id).exists())

    def test_delete_test_with_attempts_returns_204(self):
        self.client.force_authenticate(user=self.admin)
        test = Test.objects.create(
            title='Full Mock Test 1',
            total_marks=300,
            duration_minutes=180
        )
        attempt = TestAttempt.objects.create(
            user=self.student,
            test=test,
            score=250,
            status='SUBMITTED'
        )

        res = self.client.delete(f'/api/admin-panel/tests/{test.id}/')
        self.assertEqual(res.status_code, status.HTTP_204_NO_CONTENT)
        self.assertFalse(Test.objects.filter(id=test.id).exists())
        self.assertFalse(TestAttempt.objects.filter(id=attempt.id).exists())

    def test_delete_question_used_in_test_and_dpp_returns_204(self):
        self.client.force_authenticate(user=self.admin)
        q = Question.objects.create(
            chapter=self.chapter,
            question_text='Sample Question for deletion?',
            question_type='SINGLE'
        )
        test = Test.objects.create(title='Question Test', total_marks=100)
        TestQuestion.objects.create(test=test, question=q, positive_marks=4)

        dpp = DPP.objects.create(chapter=self.chapter, title='Kinematics DPP')
        DPPQuestion.objects.create(dpp=dpp, question=q, order=1)

        res = self.client.delete(f'/api/admin-panel/questions/{q.id}/')
        self.assertEqual(res.status_code, status.HTTP_204_NO_CONTENT)
        self.assertFalse(Question.objects.filter(id=q.id).exists())

    def test_delete_video_used_in_course_content_returns_204(self):
        self.client.force_authenticate(user=self.admin)
        video = Video.objects.create(
            title='Vector Basics',
            video_source_type='YOUTUBE',
            original_key='test.mp4'
        )
        course = Course.objects.create(title='Course for Video Test', price=500)
        section = CourseSection.objects.create(course=course, title='Section 1')
        ContentItem.objects.create(section=section, title='Lecture 1 Video', video=video)

        res = self.client.delete(f'/api/admin-panel/videos/{video.id}/')
        self.assertEqual(res.status_code, status.HTTP_204_NO_CONTENT)
        self.assertFalse(Video.objects.filter(id=video.id).exists())

    def test_delete_subject_and_academic_class_with_chapters_returns_204(self):
        self.client.force_authenticate(user=self.admin)
        subject = Subject.objects.create(name='Mathematics', slug='mathematics')
        cat = Category.objects.create(subject=subject, name='Algebra', slug='algebra')
        ac_class = AcademicClass.objects.create(name='Class 12', slug='class-12', code='12')
        Chapter.objects.create(category=cat, academic_class=ac_class, name='Matrices', slug='matrices', order=1)

        # Delete subject (cascades categories and chapters)
        res_sub = self.client.delete(f'/api/admin-panel/subjects/{subject.id}/')
        self.assertEqual(res_sub.status_code, status.HTTP_204_NO_CONTENT)
        self.assertFalse(Subject.objects.filter(id=subject.id).exists())

        # Delete academic class (sets chapter academic_class to null)
        res_cls = self.client.delete(f'/api/admin-panel/classes/{ac_class.id}/')
        self.assertEqual(res_cls.status_code, status.HTTP_204_NO_CONTENT)
        self.assertFalse(AcademicClass.objects.filter(id=ac_class.id).exists())


class AdminCourseCreationAndImageUploadTests(APITestCase):
    def setUp(self):
        self.admin = User.objects.create_user(
            username='course_admin',
            email='course_admin@example.com',
            password='AdminPassword123!',
            role=User.Role.ADMIN,
            is_staff=True
        )
        self.student = User.objects.create_user(
            username='course_student',
            email='course_student@example.com',
            password='StudentPassword123!',
            role=User.Role.STUDENT
        )
        self.academic_class = AcademicClass.objects.create(name='Class 11', slug='class-11', code='11')
        self.subject = Subject.objects.create(name='Physics', slug='physics')

    def _create_sample_image(self, format='PNG'):
        file_obj = io.BytesIO()
        img = Image.new('RGB', (100, 100), color=(73, 109, 137))
        img.save(file_obj, format=format)
        file_obj.seek(0)
        return file_obj

    def test_course_creation_with_uuid_classes_and_subjects(self):
        self.client.force_authenticate(user=self.admin)

        # 1. Successful course creation with valid UUIDs
        payload = {
            'title': 'JEE 2026 Ultimate Booster',
            'classes': [str(self.academic_class.id)],
            'subjects': [str(self.subject.id)],
            'price': 4999,
            'original_price': 9999,
            'exam_type': 'BOTH',
            'thumbnail_url': '/images/hero/slide-1.jpg'
        }
        res = self.client.post('/api/admin-panel/courses/', payload, format='json')
        self.assertEqual(res.status_code, status.HTTP_201_CREATED)
        created_course = Course.objects.get(id=res.data['id'])
        self.assertEqual(list(created_course.classes.all()), [self.academic_class])
        self.assertEqual(list(created_course.subjects.all()), [self.subject])

        # 2. Invalid UUID returns 400 with a readable field message
        bad_payload = {
            'title': 'Course with Invalid UUIDs',
            'classes': ['not-a-valid-uuid'],
            'subjects': [str(self.subject.id)],
        }
        res_bad = self.client.post('/api/admin-panel/courses/', bad_payload, format='json')
        self.assertEqual(res_bad.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn('classes', res_bad.data)
        classes_err = str(res_bad.data['classes'])
        self.assertTrue('Classes: please select valid classes' in classes_err or 'not a valid UUID' in classes_err or 'object does not exist' in classes_err)

    def test_course_image_upload_standalone_endpoint(self):
        url = '/api/admin-panel/courses/upload-image/'

        # 1. Anonymous -> 401
        res_anon = self.client.post(url, {})
        self.assertEqual(res_anon.status_code, status.HTTP_401_UNAUTHORIZED)

        # 2. Student -> 403
        self.client.force_authenticate(user=self.student)
        res_stud = self.client.post(url, {})
        self.assertEqual(res_stud.status_code, status.HTTP_403_FORBIDDEN)

        # 3. Admin with no file -> 400
        self.client.force_authenticate(user=self.admin)
        res_nofile = self.client.post(url, {})
        self.assertEqual(res_nofile.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn('No image file provided', res_nofile.data.get('error', ''))

        # 4. Valid PNG image upload -> 200 with image_url (mock R2)
        sample_img = self._create_sample_image('PNG')
        uploaded = SimpleUploadedFile('test.png', sample_img.read(), content_type='image/png')
        with patch('apps.adminpanel.views.process_and_upload_course_image') as mock_upload:
            mock_upload.return_value = ('https://pub-r2.test/images/courses/test.webp', 'images/courses/test.webp')
            res_success = self.client.post(url, {'image': uploaded}, format='multipart')
            self.assertEqual(res_success.status_code, status.HTTP_200_OK)
            self.assertTrue(res_success.data.get('success'))
            self.assertEqual(res_success.data.get('image_url'), 'https://pub-r2.test/images/courses/test.webp')

        # 5. Non-image file (e.g. text/pdf) -> 400
        bad_file = SimpleUploadedFile('sample.pdf', b'%PDF-1.4 sample content', content_type='application/pdf')
        res_bad = self.client.post(url, {'image': bad_file}, format='multipart')
        self.assertEqual(res_bad.status_code, status.HTTP_400_BAD_REQUEST)

        # 6. File > 5 MB -> 400
        large_content = b'A' * (5 * 1024 * 1024 + 1024)
        large_uploaded = SimpleUploadedFile('large.jpg', large_content, content_type='image/jpeg')
        res_large = self.client.post(url, {'image': large_uploaded}, format='multipart')
        self.assertEqual(res_large.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn('5 MB', res_large.data.get('error', ''))

        # 7. R2 not configured -> 503
        sample_img = self._create_sample_image('PNG')
        uploaded_r2_err = SimpleUploadedFile('test2.png', sample_img.read(), content_type='image/png')
        with patch('apps.adminpanel.views.process_and_upload_course_image', side_effect=R2StorageNotConfiguredError("Missing R2")):
            res_r2_err = self.client.post(url, {'image': uploaded_r2_err}, format='multipart')
            self.assertEqual(res_r2_err.status_code, status.HTTP_503_SERVICE_UNAVAILABLE)
            self.assertIn('File storage (R2) is not configured', res_r2_err.data.get('error', ''))

    def test_course_thumbnail_url_validation_and_sync(self):
        self.client.force_authenticate(user=self.admin)

        # 1. Insecure URLs rejected
        insecure_urls = [
            'javascript:alert(1)',
            'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAUA',
            'http://insecure.example.com/banner.jpg',
            'ftp://files.example.com/image.png'
        ]
        for bad_url in insecure_urls:
            payload = {'title': f'Bad URL Course {bad_url[:10]}', 'thumbnail_url': bad_url}
            res = self.client.post('/api/admin-panel/courses/', payload, format='json')
            self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)
            self.assertIn('thumbnail_url', res.data)

        # 2. Accepted URLs
        r2_base = getattr(settings, 'R2_PUBLIC_URL', 'https://pub-r2.test').rstrip('/')
        good_urls = [
            '/images/hero/slide-1.jpg',
            'https://images.unsplash.com/photo-sample.jpg',
            f"{r2_base}/images/courses/sample.webp"
        ]
        for idx, good_url in enumerate(good_urls):
            payload = {'title': f'Good URL Course {idx}', 'thumbnail_url': good_url}
            res = self.client.post('/api/admin-panel/courses/', payload, format='json')
            self.assertEqual(res.status_code, status.HTTP_201_CREATED)
            # Image should stay in sync with thumbnail_url
            c = Course.objects.get(id=res.data['id'])
            self.assertEqual(c.thumbnail_url, good_url)
            self.assertEqual(c.image, good_url)

    def test_course_detail_upload_image_action_still_works(self):
        self.client.force_authenticate(user=self.admin)
        course = Course.objects.create(title='Existing Course for Upload', price=1000)

        sample_img = self._create_sample_image('PNG')
        uploaded = SimpleUploadedFile('cover.png', sample_img.read(), content_type='image/png')

        with patch('apps.adminpanel.views.process_and_upload_course_image') as mock_upload:
            mock_upload.return_value = ('https://pub-r2.test/images/courses/detail.webp', 'images/courses/detail.webp')
            res = self.client.post(f'/api/admin-panel/courses/{course.id}/upload-image/', {'image': uploaded}, format='multipart')
            self.assertEqual(res.status_code, status.HTTP_200_OK)
            self.assertEqual(res.data.get('image_url'), 'https://pub-r2.test/images/courses/detail.webp')

            course.refresh_from_db()
            self.assertEqual(course.image, 'https://pub-r2.test/images/courses/detail.webp')
            self.assertEqual(course.thumbnail_url, 'https://pub-r2.test/images/courses/detail.webp')






