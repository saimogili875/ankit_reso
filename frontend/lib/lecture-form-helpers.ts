export function getSafeLectureNumber(rawValue: unknown, currentCount: number): number {
  const parsed = Number(rawValue);
  if (Number.isFinite(parsed) && parsed >= 1) {
    return Math.floor(parsed);
  }
  return Math.max(1, currentCount + 1);
}

export function extractYoutubeVideoId(url: string): string | null {
  const trimmed = url.trim();
  if (!trimmed) return null;
  if (/^[a-zA-Z0-9_-]{11}$/.test(trimmed)) return trimmed;
  const match = trimmed.match(/(?:v=|youtu\.be\/|embed\/|shorts\/)([a-zA-Z0-9_-]{11})/);
  return match ? match[1] : null;
}

export function validateLectureSubmission(params: {
  hasCourse: boolean;
  hasLocation: boolean;
  title: string;
  videoMode: 'YOUTUBE' | 'UPLOAD';
  youtubeUrl: string;
}): { error: string | null; youtubeId: string | null } {
  if (!params.hasCourse || !params.hasLocation) {
    return {
      error: 'Please choose the location (click Change above) before saving.',
      youtubeId: null,
    };
  }
  if (!params.title.trim()) {
    return { error: 'Lecture title is required.', youtubeId: null };
  }
  if (params.videoMode === 'YOUTUBE' && params.youtubeUrl.trim()) {
    const ytId = extractYoutubeVideoId(params.youtubeUrl);
    if (!ytId) {
      return {
        error: 'Invalid YouTube URL or 11-character video ID.',
        youtubeId: null,
      };
    }
    return { error: null, youtubeId: ytId };
  }
  return { error: null, youtubeId: null };
}
