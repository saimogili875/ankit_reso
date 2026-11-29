'use client';

import React, { useRef, useState } from 'react';
import { apiClient, ApiError } from '@/lib/api-client';
import { Button } from '@/components/ui/button';
import { Upload, Image as ImageIcon, X, Loader2, AlertCircle, CheckCircle2 } from 'lucide-react';

export interface ImageUploaderProps {
  value: string;
  onChange: (url: string) => void;
  onUploadingChange?: (uploading: boolean) => void;
  disabled?: boolean;
  label?: string;
  sublabel?: string;
  aspectRatioLabel?: string;
  placeholder?: string;
  previewAlt?: string;
  previewFallback?: string;
  uploadEndpoint?: string;
  fieldName?: string;
}

const MAX_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB

export function ImageUploader({
  value,
  onChange,
  onUploadingChange,
  disabled = false,
  label = 'Upload Image',
  sublabel = 'Max 5MB (JPG, PNG, WebP)',
  aspectRatioLabel = 'Auto-compressed to WebP',
  placeholder = 'https://... or /images/...',
  previewAlt = 'Preview',
  previewFallback = '/images/hero/slide-1.jpg',
  uploadEndpoint = '/admin-panel/courses/upload-image/',
  fieldName = 'image',
}: ImageUploaderProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);

  const handleFile = async (file: File) => {
    setError(null);
    setSuccess(false);

    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setError('Please upload a valid JPG, PNG, or WebP image.');
      return;
    }

    if (file.size > MAX_SIZE_BYTES) {
      setError('Image file size must be 5 MB or less.');
      return;
    }

    try {
      setIsUploading(true);
      onUploadingChange?.(true);

      const formData = new FormData();
      formData.append(fieldName, file);

      const response = await apiClient.post<{ image_url: string; success?: boolean }>(
        uploadEndpoint,
        formData
      );

      if (response?.image_url) {
        onChange(response.image_url);
        setSuccess(true);
      } else {
        setError('Upload succeeded but no image URL was returned.');
      }
    } catch (err: unknown) {
      const msg = err instanceof ApiError ? err.message : 'Failed to upload image. Please try again.';
      setError(msg);
    } finally {
      setIsUploading(false);
      onUploadingChange?.(false);
    }
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    if (disabled || isUploading) return;

    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      handleFile(e.dataTransfer.files[0]);
    }
  };

  const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (!disabled && !isUploading) {
      setDragActive(true);
    }
  };

  const handleDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      handleFile(e.target.files[0]);
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <label className="text-xs font-semibold text-slate-300 flex items-center gap-1.5">
          <ImageIcon className="w-3.5 h-3.5 text-indigo-400" />
          {label}
        </label>
        <span className="text-[11px] text-slate-500">{sublabel}</span>
      </div>

      {/* Upload Dropzone */}
      <div
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        onClick={() => !disabled && !isUploading && fileInputRef.current?.click()}
        className={`relative border-2 border-dashed rounded-xl p-4 text-center cursor-pointer transition-colors ${
          dragActive
            ? 'border-indigo-500 bg-indigo-500/10'
            : 'border-slate-800 hover:border-slate-700 bg-slate-950/60'
        } ${disabled || isUploading ? 'opacity-60 cursor-not-allowed' : ''}`}
      >
        <input
          ref={fileInputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          className="hidden"
          disabled={disabled || isUploading}
          onChange={handleChange}
        />

        <div className="flex flex-col items-center justify-center gap-2 py-2">
          {isUploading ? (
            <div className="flex flex-col items-center gap-1.5 py-1">
              <Loader2 className="w-6 h-6 text-indigo-400 animate-spin" />
              <span className="text-xs font-medium text-slate-300">
                Compressing &amp; uploading to Cloudflare R2...
              </span>
            </div>
          ) : (
            <>
              <div className="w-10 h-10 rounded-full bg-slate-900 border border-slate-800 flex items-center justify-center text-slate-400 group-hover:text-indigo-400">
                <Upload className="w-4 h-4 text-slate-300" />
              </div>
              <div className="space-y-0.5">
                <p className="text-xs font-medium text-slate-200">
                  <span className="text-indigo-400 underline">Click to upload</span> or drag and drop
                </p>
                <p className="text-[11px] text-slate-500">{aspectRatioLabel}</p>
              </div>
            </>
          )}
        </div>
      </div>

      {/* Status Messages */}
      {error && (
        <div className="flex items-center gap-2 p-2.5 rounded-lg bg-rose-950/40 border border-rose-800/60 text-rose-300 text-xs">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {success && (
        <div className="flex items-center gap-2 p-2.5 rounded-lg bg-emerald-950/40 border border-emerald-800/60 text-emerald-300 text-xs">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>Image uploaded and processed successfully!</span>
        </div>
      )}

      {/* Preview Card */}
      {value && (
        <div className="flex items-center gap-3 p-2.5 rounded-lg bg-slate-900/60 border border-slate-800">
          <div className="relative w-16 h-12 rounded bg-slate-950 border border-slate-800 overflow-hidden shrink-0">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={value}
              alt={previewAlt}
              className="w-full h-full object-cover"
              onError={(e) => {
                (e.target as HTMLImageElement).src = previewFallback;
              }}
            />
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-[11px] font-medium text-slate-300 truncate">{value}</p>
            <p className="text-[10px] text-slate-500">Active Image URL</p>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={(e) => {
              e.stopPropagation();
              onChange('');
            }}
            disabled={disabled || isUploading}
            className="h-7 px-2 text-slate-400 hover:text-rose-400 hover:bg-rose-950/30"
          >
            <X className="w-3.5 h-3.5 mr-1" />
            Clear
          </Button>
        </div>
      )}

      {/* Manual URL input fallback */}
      <div>
        <label className="block text-[11px] text-slate-400 mb-1">Or enter image URL manually:</label>
        <input
          type="text"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          disabled={disabled || isUploading}
          placeholder={placeholder}
          className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-indigo-500"
        />
      </div>
    </div>
  );
}
