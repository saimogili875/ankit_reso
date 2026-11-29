export interface QuestionOptionData {
  id?: string;
  option_text: string;
  is_correct: boolean;
}

export interface PYQMetaData {
  id?: string;
  exam?: string;
  exam_name?: string;
  year?: number;
  shift_or_paper?: string;
}

export interface QuestionItem {
  id: string;
  subject?: number;
  subject_id?: number;
  subject_name?: string;
  subject_label?: string;
  class_id?: string;
  class_name?: string;
  exam_id?: string;
  exam_name?: string;
  chapter?: string;
  chapter_name?: string;
  topic?: string;
  topic_name?: string;
  question_text: string;
  solution_text?: string;
  solution_video_url?: string;
  difficulty: 'EASY' | 'MEDIUM' | 'HARD';
  question_type: 'SINGLE' | 'MULTIPLE' | 'NUMERICAL';
  numerical_lower_bound?: string | number | null;
  numerical_upper_bound?: string | number | null;
  options: QuestionOptionData[];
  pyq_meta?: PYQMetaData;
  created_at?: string;
  updated_at?: string;
}

export interface QuestionCounts {
  total: number;
  by_type: {
    SINGLE: number;
    MULTIPLE: number;
    NUMERICAL: number;
  };
  by_difficulty: {
    EASY: number;
    MEDIUM: number;
    HARD: number;
  };
  pyq: number;
}

export interface TreeChapter {
  id: string;
  name: string;
  slug: string;
  questions_count: number;
}

export interface TreeSubject {
  id: number;
  name: string;
  slug: string;
  questions_count: number;
  chapters: TreeChapter[];
}

export interface TreeClass {
  id: string;
  name: string;
  slug: string;
  questions_count: number;
  subjects: TreeSubject[];
}

export interface TreeExam {
  id: string;
  name: string;
  slug: string;
  questions_count: number;
  classes: TreeClass[];
}

export interface TreeSelection {
  level: 'ALL' | 'EXAM' | 'CLASS' | 'SUBJECT' | 'CHAPTER';
  id?: string | number;
  name?: string;
  examId?: string;
  classId?: string;
  subjectId?: number;
  chapterId?: string;
}

export type QuestionTypeFilter = 'ALL' | 'SINGLE' | 'MULTIPLE' | 'NUMERICAL' | 'PYQ';
