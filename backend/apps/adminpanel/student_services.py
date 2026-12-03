import uuid
from django.contrib.sessions.models import Session
from django.core.cache import cache
from django.db import transaction
from django.db.models import Count, Exists, IntegerField, OuterRef, Prefetch, Q, Subquery, Sum, Value
from django.db.models.functions import Coalesce

from apps.academics.models import Course, Enrollment
from apps.accounts.clerk_sync import revoke_clerk_session
from apps.accounts.models import AdminAuditLog, User
from apps.progress.models import DPPAttempt, VideoProgress
from apps.tests.models import TestAttempt


def mask_email(email: str) -> str:
    raw = (email or '').strip()
    if '@' not in raw:
        return '***' if raw else ''
    local, domain = raw.split('@', 1)
    if len(local) <= 1:
        masked_local = '*'
    elif len(local) == 2:
        masked_local = f"{local[0]}*"
    else:
        masked_local = f"{local[0]}{'*' * min(len(local) - 2, 5)}{local[-1]}"
    return f"{masked_local}@{domain}"


def mask_phone(phone: str) -> str:
    digits = (phone or '').strip()
    if not digits:
        return ''
    if len(digits) <= 4:
        return '*' * len(digits)
    return f"{'*' * (len(digits) - 4)}{digits[-4:]}"


def _is_valid_uuid(val: str) -> bool:
    try:
        uuid.UUID(str(val))
        return True
    except (ValueError, TypeError):
        return False


def get_students_queryset(params):
    """
    Returns an optimized, N+1-free queryset of students supporting search and filters.
    """
    qs = (
        User.objects.filter(role=User.Role.STUDENT)
        .select_related('student_profile')
        .prefetch_related(
            Prefetch(
                'enrollments',
                queryset=Enrollment.objects.filter(status='ACTIVE').select_related('course'),
                to_attr='prefetched_active_enrollments',
            )
        )
        .annotate(
            ann_test_attempts_count=Coalesce(
                Subquery(
                    TestAttempt.objects.filter(user_id=OuterRef('pk'))
                    .values('user_id')
                    .annotate(c=Count('id'))
                    .values('c')[:1],
                    output_field=IntegerField(),
                ),
                Value(0),
            ),
            ann_dpp_attempts_count=Coalesce(
                Subquery(
                    DPPAttempt.objects.filter(user_id=OuterRef('pk'))
                    .values('user_id')
                    .annotate(c=Count('id'))
                    .values('c')[:1],
                    output_field=IntegerField(),
                ),
                Value(0),
            ),
            ann_completed_videos_count=Coalesce(
                Subquery(
                    VideoProgress.objects.filter(user_id=OuterRef('pk'), completed=True)
                    .values('user_id')
                    .annotate(c=Count('id'))
                    .values('c')[:1],
                    output_field=IntegerField(),
                ),
                Value(0),
            ),
            ann_dpp_correct=Coalesce(
                Subquery(
                    DPPAttempt.objects.filter(user_id=OuterRef('pk'))
                    .values('user_id')
                    .annotate(s=Sum('correct_count'))
                    .values('s')[:1],
                    output_field=IntegerField(),
                ),
                Value(0),
            ),
            ann_dpp_incorrect=Coalesce(
                Subquery(
                    DPPAttempt.objects.filter(user_id=OuterRef('pk'))
                    .values('user_id')
                    .annotate(s=Sum('incorrect_count'))
                    .values('s')[:1],
                    output_field=IntegerField(),
                ),
                Value(0),
            ),
        )
    )

    search = (params.get('search') or '').strip()
    if search:
        qs = qs.filter(
            Q(first_name__icontains=search)
            | Q(last_name__icontains=search)
            | Q(full_name__icontains=search)
            | Q(email__icontains=search)
            | Q(phone__icontains=search)
            | Q(phone_number__icontains=search)
            | Q(username__icontains=search)
            | Q(student_profile__student_code__icontains=search)
        )

    course_filter = (params.get('course') or '').strip()
    if course_filter:
        if _is_valid_uuid(course_filter):
            active_course_subq = Enrollment.objects.filter(
                user_id=OuterRef('pk'), status='ACTIVE', course_id=course_filter
            )
        else:
            active_course_subq = Enrollment.objects.filter(
                user_id=OuterRef('pk'), status='ACTIVE', course__slug=course_filter
            )
        qs = qs.filter(Exists(active_course_subq))

    class_filter = (params.get('class') or params.get('academic_class') or '').strip()
    if class_filter:
        if _is_valid_uuid(class_filter):
            class_course_subq = Enrollment.objects.filter(
                user_id=OuterRef('pk'), status='ACTIVE', course__classes__id=class_filter
            )
            qs = qs.filter(Exists(class_course_subq))
        else:
            class_course_subq = Enrollment.objects.filter(
                user_id=OuterRef('pk'), status='ACTIVE', course__classes__slug=class_filter
            )
            qs = qs.filter(
                Q(student_profile__academic_class__iexact=class_filter) | Exists(class_course_subq)
            )

    enrolled_filter = (params.get('enrolled') or '').strip().lower()
    if enrolled_filter in ('true', '1', 'yes'):
        qs = qs.filter(Exists(Enrollment.objects.filter(user_id=OuterRef('pk'), status='ACTIVE')))
    elif enrolled_filter in ('false', '0', 'no'):
        qs = qs.filter(~Exists(Enrollment.objects.filter(user_id=OuterRef('pk'), status='ACTIVE')))

    active_filter = (params.get('active') or '').strip().lower()
    if active_filter in ('true', '1', 'yes'):
        qs = qs.filter(is_active=True)
    elif active_filter in ('false', '0', 'no'):
        qs = qs.filter(is_active=False)

    return qs.order_by('-date_joined')


def _format_audit_log(log: AdminAuditLog) -> dict:
    actor_name = ''
    if log.admin:
        actor_name = log.admin.full_name or log.admin.email or log.admin.username
    return {
        'id': str(log.id),
        'action': log.action,
        'admin_name': actor_name or 'System',
        'target_student_code': log.target_student_code,
        'metadata': log.metadata or {},
        'created_at': log.created_at,
    }


def build_student_overview(student: User) -> dict:
    profile = getattr(student, 'student_profile', None)
    prefetched = getattr(student, 'prefetched_active_enrollments', None)
    if prefetched is None:
        prefetched = list(
            Enrollment.objects.filter(user=student, status='ACTIVE').select_related('course')
        )

    test_count = getattr(student, 'ann_test_attempts_count', None)
    if test_count is None:
        test_count = TestAttempt.objects.filter(user=student).count()

    dpp_count = getattr(student, 'ann_dpp_attempts_count', None)
    if dpp_count is None:
        dpp_count = DPPAttempt.objects.filter(user=student).count()

    videos_count = getattr(student, 'ann_completed_videos_count', None)
    if videos_count is None:
        videos_count = VideoProgress.objects.filter(user=student, completed=True).count()

    if hasattr(student, 'ann_dpp_correct') and hasattr(student, 'ann_dpp_incorrect'):
        total_correct = student.ann_dpp_correct or 0
        total_ans = total_correct + (student.ann_dpp_incorrect or 0)
    else:
        attempts = list(DPPAttempt.objects.filter(user=student).only('correct_count', 'incorrect_count'))
        total_correct = sum(a.correct_count for a in attempts)
        total_ans = sum(a.correct_count + a.incorrect_count for a in attempts)
    accuracy = round((total_correct / total_ans) * 100, 1) if total_ans > 0 else 0.0

    logs = (
        AdminAuditLog.objects.filter(target_student=student)
        .select_related('admin')
        .order_by('-created_at')[:15]
    )

    return {
        'id': str(student.id),
        'student_code': getattr(profile, 'student_code', '') or '',
        'full_name': student.full_name or f"{student.first_name} {student.last_name}".strip() or student.username,
        'first_name': student.first_name,
        'last_name': student.last_name,
        'email_masked': mask_email(student.email),
        'phone_masked': mask_phone(student.phone_number or student.phone or ''),
        'is_active': student.is_active,
        'is_verified': student.is_verified,
        'academic_class': getattr(profile, 'academic_class', '') or '',
        'target_exam': getattr(profile, 'target_exam', '') or '',
        'target_year': getattr(profile, 'target_year', None),
        'city': getattr(profile, 'city', '') or '',
        'state': getattr(profile, 'state', '') or '',
        'date_joined': student.date_joined,
        'last_login': student.last_login,
        'has_active_session': bool(student.active_session_key or student.active_clerk_session_id),
        'enrolled_courses': [
            {
                'course_id': str(e.course_id),
                'title': e.course.title if e.course else '',
                'slug': e.course.slug if e.course else '',
                'enrolled_at': e.enrolled_at,
            }
            for e in prefetched
        ],
        'stats': {
            'test_attempts_count': test_count,
            'dpp_attempts_count': dpp_count,
            'completed_videos_count': videos_count,
            'overall_accuracy': accuracy,
        },
        'recent_audit_logs': [_format_audit_log(log) for log in logs],
    }


def build_student_courses(student: User) -> dict:
    enrollments = list(
        Enrollment.objects.filter(user=student)
        .select_related('course')
        .order_by('-enrolled_at')
    )
    active_ids = {e.course_id for e in enrollments if e.status == 'ACTIVE'}
    available_courses = list(
        Course.objects.filter(is_published=True)
        .exclude(id__in=active_ids)
        .order_by('title')
        .values('id', 'title', 'slug', 'is_free', 'price')
    )

    return {
        'tab': 'courses',
        'student_id': str(student.id),
        'enrollments': [
            {
                'id': str(e.id),
                'course_id': str(e.course_id),
                'course_title': e.course.title if e.course else '',
                'course_slug': e.course.slug if e.course else '',
                'status': e.status,
                'enrolled_at': e.enrolled_at,
            }
            for e in enrollments
        ],
        'available_courses': [
            {
                'id': str(c['id']),
                'title': c['title'],
                'slug': c['slug'],
                'is_free': c['is_free'],
                'price': str(c['price']),
            }
            for c in available_courses
        ],
    }


def _revoke_student_sessions(student: User) -> dict:
    revoked_django = False
    revoked_clerk = False

    if student.active_session_key:
        Session.objects.filter(session_key=student.active_session_key).delete()
        cache.set(f"kicked_session_{student.active_session_key}", True, timeout=86400)
        student.active_session_key = ''
        revoked_django = True

    if student.active_clerk_session_id:
        revoked_clerk = revoke_clerk_session(student.active_clerk_session_id)
        student.active_clerk_session_id = ''

    if revoked_django or revoked_clerk or student.active_clerk_session_iat:
        student.active_clerk_session_iat = 0
        student.save(
            update_fields=['active_session_key', 'active_clerk_session_id', 'active_clerk_session_iat']
        )

    return {'revoked_django': revoked_django, 'revoked_clerk': revoked_clerk}


@transaction.atomic
def perform_student_action(admin_user: User, student: User, action: str, course_id=None, reason: str = '') -> dict:
    profile = getattr(student, 'student_profile', None)
    student_code = getattr(profile, 'student_code', '') or ''

    if action == 'toggle_block':
        student.is_active = not student.is_active
        student.save(update_fields=['is_active'])
        if not student.is_active:
            _revoke_student_sessions(student)
        audit_action = 'student_unblocked' if student.is_active else 'student_blocked'
        log = AdminAuditLog.objects.create(
            admin=admin_user,
            target_student=student,
            target_student_code=student_code,
            action=audit_action,
            metadata={'is_active': student.is_active, 'reason': reason or ''},
        )
        return {
            'message': f"Student account {'unblocked' if student.is_active else 'blocked'} successfully.",
            'is_active': student.is_active,
            'audit_log': _format_audit_log(log),
        }

    if action == 'force_logout':
        revoked = _revoke_student_sessions(student)
        log = AdminAuditLog.objects.create(
            admin=admin_user,
            target_student=student,
            target_student_code=student_code,
            action='student_force_logout',
            metadata={**revoked, 'reason': reason or ''},
        )
        return {
            'message': 'All active sessions for this student have been terminated.',
            'has_active_session': False,
            'audit_log': _format_audit_log(log),
        }

    if action == 'enroll':
        course = Course.objects.get(id=course_id)
        enrollment, created = Enrollment.objects.get_or_create(
            user=student, course=course, defaults={'status': 'ACTIVE'}
        )
        if not created and enrollment.status != 'ACTIVE':
            enrollment.status = 'ACTIVE'
            enrollment.save(update_fields=['status'])
        log = AdminAuditLog.objects.create(
            admin=admin_user,
            target_student=student,
            target_student_code=student_code,
            action='student_enrolled',
            metadata={'course_id': str(course.id), 'course_title': course.title},
        )
        return {
            'message': f"Student enrolled into {course.title} successfully.",
            'audit_log': _format_audit_log(log),
        }

    if action == 'unenroll':
        course = Course.objects.filter(id=course_id).first()
        Enrollment.objects.filter(user=student, course_id=course_id).update(status='INACTIVE')
        log = AdminAuditLog.objects.create(
            admin=admin_user,
            target_student=student,
            target_student_code=student_code,
            action='student_unenrolled',
            metadata={
                'course_id': str(course_id),
                'course_title': course.title if course else '',
            },
        )
        return {
            'message': 'Course un-enrolled successfully.',
            'audit_log': _format_audit_log(log),
        }

    raise ValueError(f"Unsupported action: {action}")
