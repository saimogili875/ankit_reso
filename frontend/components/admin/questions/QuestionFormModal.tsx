'use client';

import React, { useState, useEffect } from 'react';
import {
  HelpCircle,
  Radio,
  CheckSquare,
  Hash,
  Plus,
  Trash2,
  X,
  Loader2,
  Sparkles,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { AcademicPicker } from '@/components/admin';
import { QuestionItem, QuestionOptionData, TreeSelection } from './types';

interface QuestionFormModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (payload: Partial<QuestionItem>) => Promise<void>;
  editingQuestion: QuestionItem | null;
  treeSelection: TreeSelection;
  defaultType: 'SINGLE' | 'MULTIPLE' | 'NUMERICAL';
  exams: Array<{ id: string; name: string }>;
  isSaving: boolean;
}

export const QuestionFormModal: React.FC<QuestionFormModalProps> = ({
  isOpen,
  onClose,
  onSave,
  editingQuestion,
  treeSelection,
  defaultType,
  exams,
  isSaving,
}) => {
  // Form fields
  const [subjectId, setSubjectId] = useState<number | undefined>(undefined);
  const [chapterId, setChapterId] = useState<string | undefined>(undefined);
  const [questionType, setQuestionType] = useState<'SINGLE' | 'MULTIPLE' | 'NUMERICAL'>('SINGLE');
  const [difficulty, setDifficulty] = useState<'EASY' | 'MEDIUM' | 'HARD'>('MEDIUM');
  const [questionText, setQuestionText] = useState('');
  const [solutionText, setSolutionText] = useState('');
  const [solutionVideoUrl, setSolutionVideoUrl] = useState('');

  // Numerical bounds
  const [numericalLower, setNumericalLower] = useState<string>('');
  const [numericalUpper, setNumericalUpper] = useState<string>('');

  // MCQ Options
  const [options, setOptions] = useState<QuestionOptionData[]>([
    { option_text: '', is_correct: false },
    { option_text: '', is_correct: false },
    { option_text: '', is_correct: false },
    { option_text: '', is_correct: false },
  ]);

  // PYQ Meta
  const [isPyq, setIsPyq] = useState(false);
  const [pyqExam, setPyqExam] = useState('');
  const [pyqYear, setPyqYear] = useState<number>(new Date().getFullYear());
  const [pyqShift, setPyqShift] = useState('');

  const [formError, setFormError] = useState('');

  useEffect(() => {
    if (editingQuestion) {
      setSubjectId(editingQuestion.subject || editingQuestion.subject_id);
      setChapterId(editingQuestion.chapter || undefined);
      setQuestionType(editingQuestion.question_type);
      setDifficulty(editingQuestion.difficulty);
      setQuestionText(editingQuestion.question_text || '');
      setSolutionText(editingQuestion.solution_text || '');
      setSolutionVideoUrl(editingQuestion.solution_video_url || '');
      setNumericalLower(
        editingQuestion.numerical_lower_bound !== undefined && editingQuestion.numerical_lower_bound !== null
          ? String(editingQuestion.numerical_lower_bound)
          : ''
      );
      setNumericalUpper(
        editingQuestion.numerical_upper_bound !== undefined && editingQuestion.numerical_upper_bound !== null
          ? String(editingQuestion.numerical_upper_bound)
          : ''
      );

      if (editingQuestion.options && editingQuestion.options.length > 0) {
        setOptions(editingQuestion.options.map((o) => ({ ...o })));
      } else {
        setOptions([
          { option_text: '', is_correct: false },
          { option_text: '', is_correct: false },
          { option_text: '', is_correct: false },
          { option_text: '', is_correct: false },
        ]);
      }

      if (editingQuestion.pyq_meta) {
        setIsPyq(true);
        setPyqExam(editingQuestion.pyq_meta.exam || '');
        setPyqYear(editingQuestion.pyq_meta.year || new Date().getFullYear());
        setPyqShift(editingQuestion.pyq_meta.shift_or_paper || '');
      } else {
        setIsPyq(false);
        setPyqExam(exams.length > 0 ? exams[0].id : '');
        setPyqYear(new Date().getFullYear());
        setPyqShift('');
      }
    } else {
      // Pre-fill from tree selection and defaultType
      setSubjectId(treeSelection.subjectId);
      setChapterId(treeSelection.chapterId);
      setQuestionType(defaultType);
      setDifficulty('MEDIUM');
      setQuestionText('');
      setSolutionText('');
      setSolutionVideoUrl('');
      setNumericalLower('');
      setNumericalUpper('');
      setOptions([
        { option_text: '', is_correct: true },
        { option_text: '', is_correct: false },
        { option_text: '', is_correct: false },
        { option_text: '', is_correct: false },
      ]);
      setIsPyq(false);
      setPyqExam(exams.length > 0 ? exams[0].id : '');
      setPyqYear(new Date().getFullYear());
      setPyqShift('');
    }
    setFormError('');
  }, [editingQuestion, treeSelection, defaultType, exams]);

  const handleOptionChange = (index: number, text: string) => {
    setOptions((prev) => {
      const next = [...prev];
      next[index] = { ...next[index], option_text: text };
      return next;
    });
  };

  const handleSingleSelect = (index: number) => {
    setOptions((prev) =>
      prev.map((opt, i) => ({
        ...opt,
        is_correct: i === index,
      }))
    );
  };

  const handleMultipleToggle = (index: number) => {
    setOptions((prev) => {
      const next = [...prev];
      next[index] = { ...next[index], is_correct: !next[index].is_correct };
      return next;
    });
  };

  const addOption = () => {
    setOptions((prev) => [...prev, { option_text: '', is_correct: false }]);
  };

  const removeOption = (index: number) => {
    if (options.length <= 2) {
      setFormError('MCQ questions require at least 2 options.');
      return;
    }
    setOptions((prev) => prev.filter((_, i) => i !== index));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');

    if (!questionText.trim()) {
      setFormError('Question text cannot be empty.');
      return;
    }

    if (!chapterId) {
      setFormError('Please select a Chapter for this question using the Academic Picker.');
      return;
    }

    // Type-specific validations
    if (questionType === 'SINGLE') {
      const validOpts = options.filter((o) => o.option_text.trim());
      if (validOpts.length < 2) {
        setFormError('Single Choice questions require at least 2 valid options.');
        return;
      }
      const correctOpts = validOpts.filter((o) => o.is_correct);
      if (correctOpts.length !== 1) {
        setFormError('Please select exactly one correct option.');
        return;
      }
    } else if (questionType === 'MULTIPLE') {
      const validOpts = options.filter((o) => o.option_text.trim());
      if (validOpts.length < 2) {
        setFormError('Multiple Choice questions require at least 2 valid options.');
        return;
      }
      const correctOpts = validOpts.filter((o) => o.is_correct);
      if (correctOpts.length < 1) {
        setFormError('Please select at least one correct option for Multiple Choice.');
        return;
      }
    } else if (questionType === 'NUMERICAL') {
      if (!numericalLower.trim()) {
        setFormError('Numerical answer lower bound is required.');
        return;
      }
      const lower = parseFloat(numericalLower);
      const upper = numericalUpper.trim() ? parseFloat(numericalUpper) : lower;
      if (isNaN(lower) || isNaN(upper)) {
        setFormError('Please enter valid numeric values for numerical answers.');
        return;
      }
      if (upper < lower) {
        setFormError('Upper bound must be greater than or equal to lower bound.');
        return;
      }
    }

    const payload: Record<string, unknown> = {
      subject: subjectId || null,
      chapter: chapterId || null,
      question_type: questionType,
      difficulty,
      question_text: questionText.trim(),
      solution_text: solutionText.trim(),
      solution_video_url: solutionVideoUrl.trim() || null,
    };

    if (questionType === 'NUMERICAL') {
      const lower = parseFloat(numericalLower);
      const upper = numericalUpper.trim() ? parseFloat(numericalUpper) : lower;
      payload.numerical_lower_bound = lower;
      payload.numerical_upper_bound = upper;
      payload.options = [
        {
          option_text: numericalUpper.trim() && numericalUpper !== numericalLower ? `${lower} - ${upper}` : `${lower}`,
          is_correct: true,
        },
      ];
    } else {
      payload.numerical_lower_bound = null;
      payload.numerical_upper_bound = null;
      payload.options = options
        .filter((o) => o.option_text.trim())
        .map((o) => ({
          option_text: o.option_text.trim(),
          is_correct: o.is_correct,
        }));
    }

    if (isPyq && pyqExam) {
      payload.pyq_exam = pyqExam;
      payload.pyq_year = pyqYear;
      payload.pyq_shift_or_paper = pyqShift.trim();
    } else {
      payload.pyq_exam = null;
    }

    try {
      await onSave(payload as Partial<QuestionItem>);
      onClose();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to save question.';
      setFormError(msg);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
      <div className="bg-slate-900 border border-slate-800 rounded-2xl w-full max-w-3xl max-h-[92vh] flex flex-col shadow-2xl animate-in fade-in-50">
        {/* Header */}
        <div className="p-5 border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <HelpCircle className="w-5 h-5 text-brand-400" />
            <h2 className="text-base sm:text-lg font-bold text-slate-100">
              {editingQuestion ? 'Edit Question' : 'Create New Question'}
            </h2>
          </div>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-200 p-1">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="p-5 overflow-y-auto space-y-4 flex-1">
          {formError && (
            <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs">
              {formError}
            </div>
          )}

          {/* Academic Scope Picker */}
          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1.5">
              Syllabus Location (Subject & Chapter) *
            </label>
            <AcademicPicker
              size="sm"
              subjectId={subjectId}
              chapterId={chapterId}
              onChange={({ subjectId: sId, chapterId: cId }) => {
                setSubjectId(sId);
                setChapterId(cId);
              }}
            />
          </div>

          {/* Type & Difficulty Row */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                Question Type *
              </label>
              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() => setQuestionType('SINGLE')}
                  className={`py-2 px-2 rounded-xl text-xs font-semibold flex items-center justify-center gap-1 transition-all ${
                    questionType === 'SINGLE'
                      ? 'bg-blue-600 text-white shadow-md shadow-blue-600/30'
                      : 'bg-slate-950 text-slate-400 border border-slate-800 hover:text-slate-200'
                  }`}
                >
                  <Radio className="w-3.5 h-3.5" />
                  <span>Single</span>
                </button>
                <button
                  type="button"
                  onClick={() => setQuestionType('MULTIPLE')}
                  className={`py-2 px-2 rounded-xl text-xs font-semibold flex items-center justify-center gap-1 transition-all ${
                    questionType === 'MULTIPLE'
                      ? 'bg-purple-600 text-white shadow-md shadow-purple-600/30'
                      : 'bg-slate-950 text-slate-400 border border-slate-800 hover:text-slate-200'
                  }`}
                >
                  <CheckSquare className="w-3.5 h-3.5" />
                  <span>Multiple</span>
                </button>
                <button
                  type="button"
                  onClick={() => setQuestionType('NUMERICAL')}
                  className={`py-2 px-2 rounded-xl text-xs font-semibold flex items-center justify-center gap-1 transition-all ${
                    questionType === 'NUMERICAL'
                      ? 'bg-emerald-600 text-white shadow-md shadow-emerald-600/30'
                      : 'bg-slate-950 text-slate-400 border border-slate-800 hover:text-slate-200'
                  }`}
                >
                  <Hash className="w-3.5 h-3.5" />
                  <span>Numerical</span>
                </button>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                Difficulty Level *
              </label>
              <select
                value={difficulty}
                onChange={(e) => setDifficulty(e.target.value as 'EASY' | 'MEDIUM' | 'HARD')}
                className="w-full bg-slate-950 border border-slate-800 rounded-xl p-2.5 text-xs text-slate-100 focus:outline-none focus:border-brand-500"
              >
                <option value="EASY">Easy</option>
                <option value="MEDIUM">Medium (Standard JEE)</option>
                <option value="HARD">Hard (Advanced Level)</option>
              </select>
            </div>
          </div>

          {/* Question Text */}
          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1.5">
              Question Text *
            </label>
            <textarea
              required
              rows={4}
              value={questionText}
              onChange={(e) => setQuestionText(e.target.value)}
              placeholder="Enter question problem statement... (supports LaTeX math formatting like $x^2 + y^2 = r^2$)"
              className="w-full bg-slate-950 border border-slate-800 rounded-xl p-3 text-sm text-slate-100 focus:outline-none focus:border-brand-500 font-sans leading-relaxed"
            />
          </div>

          {/* Type-Specific Answer Inputs */}
          {questionType === 'NUMERICAL' ? (
            <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 space-y-3">
              <div className="flex items-center gap-2">
                <Hash className="w-4 h-4 text-emerald-400" />
                <h4 className="text-xs font-bold text-slate-200">Numerical Answer Range</h4>
              </div>
              <p className="text-[11px] text-slate-400">
                For integer or single-number answers, enter the exact value in Lower Bound (Upper Bound will match automatically).
                For range answers with tolerance, specify distinct lower and upper limits.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-400 mb-1">
                    Lower Bound / Exact Answer *
                  </label>
                  <input
                    type="number"
                    step="any"
                    required
                    value={numericalLower}
                    onChange={(e) => {
                      const val = e.target.value;
                      setNumericalLower(val);
                      if (!numericalUpper || numericalUpper === numericalLower) {
                        setNumericalUpper(val);
                      }
                    }}
                    placeholder="e.g. 4.5 or 12"
                    className="w-full bg-slate-900 border border-slate-800 rounded-lg p-2.5 text-sm font-mono text-slate-100 focus:outline-none focus:border-brand-500"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-400 mb-1">
                    Upper Bound (Optional range ceiling)
                  </label>
                  <input
                    type="number"
                    step="any"
                    value={numericalUpper}
                    onChange={(e) => setNumericalUpper(e.target.value)}
                    placeholder="e.g. 4.5 or 12"
                    className="w-full bg-slate-900 border border-slate-800 rounded-lg p-2.5 text-sm font-mono text-slate-100 focus:outline-none focus:border-brand-500"
                  />
                </div>
              </div>
            </div>
          ) : (
            <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  {questionType === 'SINGLE' ? (
                    <Radio className="w-4 h-4 text-blue-400" />
                  ) : (
                    <CheckSquare className="w-4 h-4 text-purple-400" />
                  )}
                  <h4 className="text-xs font-bold text-slate-200">
                    {questionType === 'SINGLE'
                      ? 'Answer Options (Select the 1 correct answer via radio)'
                      : 'Answer Options (Select all correct answers via checkboxes)'}
                  </h4>
                </div>
                <button
                  type="button"
                  onClick={addOption}
                  className="text-xs text-brand-400 hover:text-brand-300 flex items-center gap-1 font-semibold"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Option</span>
                </button>
              </div>

              <div className="space-y-2.5">
                {options.map((opt, idx) => {
                  const labelChar = String.fromCharCode(65 + idx); // A, B, C, D...
                  return (
                    <div
                      key={idx}
                      className={`flex items-center gap-2.5 p-2 rounded-xl border transition-colors ${
                        opt.is_correct
                          ? 'bg-brand-500/10 border-brand-500/40'
                          : 'bg-slate-900/80 border-slate-800'
                      }`}
                    >
                      {/* Selection selector */}
                      {questionType === 'SINGLE' ? (
                        <button
                          type="button"
                          onClick={() => handleSingleSelect(idx)}
                          className={`w-6 h-6 rounded-full flex items-center justify-center font-bold text-xs shrink-0 transition-colors ${
                            opt.is_correct
                              ? 'bg-blue-600 text-white'
                              : 'bg-slate-800 text-slate-400 hover:bg-slate-700'
                          }`}
                        >
                          {labelChar}
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleMultipleToggle(idx)}
                          className={`w-6 h-6 rounded-md flex items-center justify-center font-bold text-xs shrink-0 transition-colors ${
                            opt.is_correct
                              ? 'bg-purple-600 text-white'
                              : 'bg-slate-800 text-slate-400 hover:bg-slate-700'
                          }`}
                        >
                          {labelChar}
                        </button>
                      )}

                      <input
                        type="text"
                        required
                        value={opt.option_text}
                        onChange={(e) => handleOptionChange(idx, e.target.value)}
                        placeholder={`Option ${labelChar} text...`}
                        className="flex-1 bg-transparent border-0 text-xs text-slate-100 focus:outline-none"
                      />

                      {options.length > 2 && (
                        <button
                          type="button"
                          onClick={() => removeOption(idx)}
                          className="text-slate-500 hover:text-rose-400 p-1"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Solution & Video Explanation */}
          <div className="space-y-3 pt-1">
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1">
                Step-by-step Solution Text (Optional)
              </label>
              <textarea
                rows={3}
                value={solutionText}
                onChange={(e) => setSolutionText(e.target.value)}
                placeholder="Detailed derivation or reasoning shown after student submits..."
                className="w-full bg-slate-950 border border-slate-800 rounded-xl p-3 text-xs text-slate-100 focus:outline-none focus:border-brand-500 leading-relaxed font-sans"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1">
                Video Solution URL (Optional YouTube or video link)
              </label>
              <input
                type="text"
                value={solutionVideoUrl}
                onChange={(e) => setSolutionVideoUrl(e.target.value)}
                placeholder="https://www.youtube.com/watch?v=..."
                className="w-full bg-slate-950 border border-slate-800 rounded-xl p-2.5 text-xs text-slate-100 focus:outline-none focus:border-brand-500 font-mono"
              />
            </div>
          </div>

          {/* PYQ Tag Toggle */}
          <div className="pt-2 border-t border-slate-800">
            <div className="flex items-center gap-2 mb-2">
              <input
                type="checkbox"
                id="is_pyq"
                checked={isPyq}
                onChange={(e) => setIsPyq(e.target.checked)}
                className="w-4 h-4 rounded border-slate-800 bg-slate-950 text-amber-500"
              />
              <label htmlFor="is_pyq" className="text-xs font-bold text-slate-200 cursor-pointer flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                Tag as Previous Year Question (PYQ)
              </label>
            </div>

            {isPyq && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3 bg-slate-950/60 rounded-xl border border-amber-500/20">
                <div>
                  <label className="block text-[10px] font-semibold text-slate-400 mb-1">Exam *</label>
                  <select
                    value={pyqExam}
                    onChange={(e) => setPyqExam(e.target.value)}
                    className="w-full bg-slate-900 border border-slate-800 rounded-lg p-2 text-xs text-slate-100 focus:outline-none focus:border-brand-500"
                  >
                    {exams.map((ex) => (
                      <option key={ex.id} value={ex.id}>{ex.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] font-semibold text-slate-400 mb-1">Year *</label>
                  <input
                    type="number"
                    min={1990}
                    max={2030}
                    value={pyqYear}
                    onChange={(e) => setPyqYear(parseInt(e.target.value) || 2024)}
                    className="w-full bg-slate-900 border border-slate-800 rounded-lg p-2 text-xs font-mono text-slate-100 focus:outline-none focus:border-brand-500"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-semibold text-slate-400 mb-1">Shift / Paper</label>
                  <input
                    type="text"
                    value={pyqShift}
                    onChange={(e) => setPyqShift(e.target.value)}
                    placeholder="e.g. Jan 27 Shift 1"
                    className="w-full bg-slate-900 border border-slate-800 rounded-lg p-2 text-xs text-slate-100 focus:outline-none focus:border-brand-500"
                  />
                </div>
              </div>
            )}
          </div>

          {/* Modal Footer */}
          <div className="pt-4 border-t border-slate-800 flex justify-end gap-3">
            <Button type="button" variant="outline" onClick={onClose} className="border-slate-800 text-slate-300">
              Cancel
            </Button>
            <Button type="submit" disabled={isSaving} className="bg-brand-500 hover:bg-brand-600 text-white font-semibold">
              {isSaving && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
              {editingQuestion ? 'Update Question' : 'Save Question'}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
};
