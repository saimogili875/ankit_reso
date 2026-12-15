from django.db import models
from django.db.models import Q
from rest_framework import status
from rest_framework.response import Response

from apps.academics.models import Chapter, CourseChapter, Enrollment
from .models import DPP


def _resolve_root_with_chain(obj, fk_attr: str, model_cls):
    """Follow LINK chain (obj -> fk -> ...) to root, guarding against cycles."""
    curr = obj
    seen = [curr.pk]
    seen_set = {curr.pk}
    while getattr(curr, 'share_mode', None) == 'LINK' and getattr(curr, f'{fk_attr}_id', None):
        parent_id = getattr(curr, f'{fk_attr}_id')
        if parent_id in seen_set:
            break
        parent = model_cls.objects.select_related(fk_attr).filter(pk=parent_id).first()
        if not parent:
            break
        seen.append(parent.pk)
        seen_set.add(parent.pk)
        curr = parent
    return curr, seen_set


def resolve_root_dpp(dpp: DPP) -> DPP:
    """Follow DPP LINK chain via source_dpp to the root DPP, guarding against cycles."""
    root, _ = _resolve_root_with_chain(dpp, 'source_dpp', DPP)
    return root


def dpp_access_course_ids(dpp: DPP) -> set:
    """
    Return the set of Course IDs granting access to `dpp`:
    a) dpp.course_id
    b) courses of every DPP in the same LINK family
    c) courses in CourseChapter for dpp.chapter_id
    d) courses in CourseChapter for chapters in the same chapter LINK family
    """
    course_ids = set()
    if dpp.course_id:
        course_ids.add(dpp.course_id)

    root_dpp, dpp_chain_ids = _resolve_root_with_chain(dpp, 'source_dpp', DPP)
    family_dpp_courses = (
        DPP.objects.filter(
            Q(pk__in=dpp_chain_ids) | Q(source_dpp_id=root_dpp.pk, share_mode='LINK')
        )
        .exclude(course_id__isnull=True)
        .values_list('course_id', flat=True)
    )
    course_ids.update(family_dpp_courses)

    if dpp.chapter_id:
        chapter = dpp.chapter
        if chapter is not None:
            root_chap, chap_chain_ids = _resolve_root_with_chain(chapter, 'source_chapter', Chapter)
            chap_family_ids = set(chap_chain_ids)
            chap_family_ids.update(
                Chapter.objects.filter(
                    source_chapter_id=root_chap.pk, share_mode='LINK'
                ).values_list('id', flat=True)
            )
            cc_courses = CourseChapter.objects.filter(
                chapter_id__in=chap_family_ids
            ).values_list('course_id', flat=True)
            course_ids.update(cc_courses)

    return course_ids


def user_can_access_dpp(user, dpp: DPP):
    """
    Checks enrollment / admin access for a DPP across its course, LINK family,
    and CourseChapter / chapter LINK family.
    """
    if not user or not user.is_authenticated:
        return False, Response({'error': 'Authentication required.'}, status=status.HTTP_401_UNAUTHORIZED)
    if user.is_staff or getattr(user, 'role', '') == 'ADMIN':
        return True, None

    access_course_ids = dpp_access_course_ids(dpp)
    if not access_course_ids:
        return True, None

    is_enrolled = Enrollment.objects.filter(
        user=user,
        course_id__in=access_course_ids,
        status='ACTIVE',
    ).exists()
    if not is_enrolled:
        msg = (
            'Enrollment in this course is required to access its DPPs.'
            if dpp.course_id
            else 'Enrollment in an eligible course is required to access this DPP.'
        )
        return False, Response({'error': msg}, status=status.HTTP_403_FORBIDDEN)

    return True, None


def dpps_for_courses_q(course_ids) -> Q:
    """
    Build a Q filter matching DPPs accessible through any course in `course_ids`
    (direct course, DPP LINK family, or CourseChapter / chapter LINK family).
    """
    return (
        Q(course_id__in=course_ids)
        | Q(share_mode='LINK', source_dpp__course_id__in=course_ids)
        | Q(shared_copies__share_mode='LINK', shared_copies__course_id__in=course_ids)
        | Q(
            share_mode='LINK',
            source_dpp__shared_copies__share_mode='LINK',
            source_dpp__shared_copies__course_id__in=course_ids,
        )
        | Q(chapter__course_links__course_id__in=course_ids)
        | Q(chapter__share_mode='LINK', chapter__source_chapter__course_links__course_id__in=course_ids)
        | Q(chapter__shared_copies__share_mode='LINK', chapter__shared_copies__course_links__course_id__in=course_ids)
        | Q(
            chapter__share_mode='LINK',
            chapter__source_chapter__shared_copies__share_mode='LINK',
            chapter__source_chapter__shared_copies__course_links__course_id__in=course_ids,
        )
    )


def unscoped_dpps_q() -> Q:
    """DPPs with no course and no CourseChapter links remain open to authenticated users."""
    return Q(course__isnull=True, chapter__course_links__isnull=True)


def resolve_dpp_questions_qs(dpp: DPP):
    """
    Return ordered DPPQuestion queryset for `dpp`, falling back to the root DPP's
    questions if `dpp` is a LINK copy with no own DPPQuestion rows.
    """
    qs = (
        dpp.dpp_questions.select_related('question')
        .prefetch_related('question__options')
        .all()
        .order_by('order')
    )
    if qs.exists() or dpp.share_mode != 'LINK':
        return qs
    root = resolve_root_dpp(dpp)
    if root.pk != dpp.pk:
        return (
            root.dpp_questions.select_related('question')
            .prefetch_related('question__options')
            .all()
            .order_by('order')
        )
    return qs
