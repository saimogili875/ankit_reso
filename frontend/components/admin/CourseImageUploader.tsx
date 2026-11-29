'use client';

import React, { useState, useRef } from 'react';
import { Upload, X, Image as ImageIcon, Loader2, AlertCircle, RefreshCw, ChevronDown, ChevronUp } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { apiClient, ApiError } from '@/lib/api-client';

const DEFAULT_COURSE_PLACEHOLDER = '/images/hero/slide-1.jpg';
const MAX_FILE_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB
const ALLOWED_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

export interface CourseImageUploaderProps {
  value: string;
  onChange: (url: string) => void;
  onUploadingChange?: (uploading: boolean) => void;
  disabled?: boolean;
}

export function CourseImageUploader({
  value,
  onChange,
  onUploadingChange,
  disabled = false,
}: CourseImageUploaderProps) {
  const [isUploading, setIsUploading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [showManualUrl, setShowManualUrl] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const displayUrl = previewUrl || value || DEFAULT_COURSE_PLACEHOLDER;
  const isDefaultImage = !value || value === DEFAULT_COURSE_PLACEHOLDER;

  const setUploadingState = (uploading: boolean) => {
    setIsUploading(uploading);
    onUploadingChange?.(uploading);
  };

  const handleValidateAndUpload = async (file: File) => {
    setErrorMessage(null);

    // 1. Client-side validation: MIME Type
    if (!ALLOWED_MIME_TYPES.includes(file.type.toLowerCase())) {
      setErrorMessage('Invalid file format. Please upload a JPG, PNG, or WebP image.');
      return;
    }

    // 2. Client-side validation: Size limit
    if (file.size > MAX_FILE_SIZE_BYTES) {
      const sizeMb = (file.size / (1024 * 1024)).toFixed(1);
      setErrorMessage(`File is too large (${sizeMb} MB). Maximum allowed size is 5 MB.`);
      return;
    }

    // 3. Immediate local preview
    const localUrl = URL.createObjectURL(file);
    setPreviewUrl(localUrl);
    setUploadingState(true);

    try {
      const formData = new FormData();
      formData.append('image', file);

      const res = await apiClient.post<{ success: boolean; image_url: string }>(
        '/admin-panel/courses/upload-image/',
        formData
      );

      if (res?.image_url) {
        onChange(res.image_url);
        setPreviewUrl(null); // Switch to permanent public URL
      } else {
        throw new Error('Image URL was not returned by server.');
      }
    } catch (err: unknown) {
      console.error('[CourseImageUploader] Upload failed:', err);
      let errorText = 'Failed to upload image. Please try again.';
      if (err instanceof ApiError) {
        errorText = err.message;
      } else if (err instanceof Error) {
        errorText = err.message;
      }
      setErrorMessage(errorText);
      setPreviewUrl(null);
    } finally {
      setUploadingState(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      handleValidateAndUpload(file);
    }
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    if (!disabled && !isUploading) {
      setIsDragging(true);
    }
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    if (disabled || isUploading) return;
    const file = e.dataTransfer.files?.[0];
    if (file) {
      handleValidateAndUpload(file);
    }
  };

  const handleRemoveImage = () => {
    setPreviewUrl(null);
    setErrorMessage(null);
    onChange(DEFAULT_COURSE_PLACEHOLDER);
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <label className="block text-xs font-semibold text-slate-300">Course Thumbnail Image</label>
        <span className="text-[11px] text-slate-500">16:9 Aspect Ratio</span>
      </div>

      {/* Main Upload / Preview Box */}
      <div
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        className={`relative border-2 border-dashed rounded-xl p-3 sm:p-4 transition-all bg-slate-950/60 ${
          isDragging
            ? 'border-brand-500 bg-brand-500/10'
            : errorMessage
            ? 'border-rose-500/50'
            : 'border-slate-800 hover:border-slate-700'
        }`}
      >
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-center">
          {/* 16:9 Image Preview Frame */}
          <div className="sm:col-span-5 relative aspect-video w-full rounded-lg overflow-hidden border border-slate-800 bg-slate-900 flex items-center justify-center">
            {displayUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={displayUrl}
                alt="Course Thumbnail Preview"
                className={`w-full h-full object-cover transition-opacity duration-200 ${
                  isUploading ? 'opacity-40' : 'opacity-100'
                }`}
              />
            ) : (
              <div className="flex flex-col items-center justify-center text-slate-600 gap-1.5 p-4 text-center">
                <ImageIcon className="w-8 h-8 opacity-40" />
                <span className="text-[11px]">No thumbnail selected</span>
              </div>
            )}

            {isUploading && (
              <div className="absolute inset-0 flex flex-col items-center justify-center bg-slate-950/70 gap-2 text-brand-400">
                <Loader2 className="w-6 h-6 animate-spin" />
                <span className="text-xs font-semibold">Uploading & Optimizing...</span>
              </div>
            )}
          </div>

          {/* Action Controls & Guidelines */}
          <div className="sm:col-span-7 flex flex-col justify-between space-y-3">
            <div>
              <p className="text-xs font-medium text-slate-200">
                {isDefaultImage ? 'Default Placeholder in use' : 'Custom Cover Image Active'}
              </p>
              <p className="text-[11px] text-slate-400 mt-0.5 leading-relaxed">
                Best size 1280x720 (16:9). JPG, PNG or WebP, max 5 MB. It is resized and converted to WebP automatically.
              </p>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="hidden"
                disabled={disabled || isUploading}
                onChange={handleFileChange}
              />

              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={disabled || isUploading}
                onClick={() => fileInputRef.current?.click()}
                className="bg-slate-900 border-slate-700 hover:bg-slate-800 text-xs text-slate-200 gap-1.5"
              >
                {isDefaultImage ? (
                  <>
                    <Upload className="w-3.5 h-3.5 text-brand-400" />
                    <span>Choose Image</span>
                  </>
                ) : (
                  <>
                    <RefreshCw className="w-3.5 h-3.5 text-brand-400" />
                    <span>Replace Image</span>
                  </>
                )}
              </Button>

              {!isDefaultImage && (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={disabled || isUploading}
                  onClick={handleRemoveImage}
                  className="text-xs text-rose-400 hover:text-rose-300 hover:bg-rose-500/10 gap-1"
                >
                  <X className="w-3.5 h-3.5" />
                  <span>Remove</span>
                </Button>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Error Message Alert */}
      {errorMessage && (
        <div className="p-2.5 rounded-lg bg-rose-500/10 border border-rose-500/20 text-rose-400 flex items-start gap-2 text-xs">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <div className="flex-1">
            <span>{errorMessage}</span>
          </div>
          <button
            type="button"
            onClick={() => setErrorMessage(null)}
            className="text-rose-400 hover:text-rose-200"
          >
            ✕
          </button>
        </div>
      )}

      {/* Collapsed Manual URL Option */}
      <div className="pt-1">
        <button
          type="button"
          onClick={() => setShowManualUrl(!showManualUrl)}
          className="text-[11px] text-slate-500 hover:text-slate-300 flex items-center gap-1 transition-colors"
        >
          {showManualUrl ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
          <span>Use an image URL instead</span>
        </button>

        {showManualUrl && (
          <div className="mt-2 p-3 rounded-lg bg-slate-900/60 border border-slate-800 space-y-1.5">
            <label className="block text-[11px] text-slate-400">Direct Public URL</label>
            <input
              type="text"
              value={value}
              disabled={disabled || isUploading}
              onChange={(e) => onChange(e.target.value)}
              placeholder="/images/hero/slide-1.jpg or https://..."
              className="w-full bg-slate-950 border border-slate-800 rounded-lg p-2 text-xs text-slate-100 font-mono focus:outline-none focus:border-brand-500"
            />
          </div>
        )}
      </div>
    </div>
  );
}
