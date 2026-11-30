"use client";

import React from "react";

export function PageSkeleton({ cards = 4 }: { cards?: number }) {
  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-6 animate-fade-up">
      <div className="flex items-center justify-between gap-4">
        <div className="space-y-2">
          <div className="h-7 w-60 rounded-xl skeleton-shimmer" />
          <div className="h-4 w-80 max-w-full rounded-lg skeleton-shimmer" />
        </div>
        <div className="h-10 w-36 rounded-xl skeleton-shimmer" />
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {Array.from({ length: cards }).map((_, idx) => (
          <div key={idx} className="bg-white rounded-2xl border border-stone-200/80 p-5 space-y-3">
            <div className="h-3.5 w-24 rounded skeleton-shimmer" />
            <div className="h-8 w-32 rounded-lg skeleton-shimmer" />
            <div className="h-3 w-40 rounded skeleton-shimmer" />
          </div>
        ))}
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="bg-white rounded-2xl border border-stone-200/80 p-6 h-56 skeleton-shimmer" />
        <div className="bg-white rounded-2xl border border-stone-200/80 p-6 h-56 skeleton-shimmer" />
      </div>
    </div>
  );
}
