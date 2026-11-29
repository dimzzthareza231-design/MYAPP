import React, { useState } from 'react';
import { Save, Eye, Check, X, Plus, GripVertical, Image, Video, Trash2, FileText } from 'lucide-react';

export function EditorPanduan() {
  const [activeTab, setActiveTab] = useState('info');
  const [content, setContent] = useState('');
  
  const tabs = [
    { id: 'info', label: 'Info Dasar' },
    { id: 'konten', label: 'Konten Utama' },
    { id: 'langkah', label: 'Langkah-langkah' },
    { id: 'tips', label: 'Tips & Peringatan' },
    { id: 'faq', label: 'FAQ' },
    { id: 'lampiran', label: 'Lampiran' },
  ];

  return (
    <div className="p-6 h-full flex flex-col">
      <div className="flex justify-between items-center mb-6 shrink-0">
        <div>
          <h1 className="text-2xl font-bold text-slate-800 dark:text-white">Buat Panduan Baru</h1>
          <p className="text-slate-500">Tulis dan desain panduan sistem</p>
        </div>
        <div className="flex gap-2">
          <button className="px-4 py-2 border border-slate-300 rounded-lg text-sm font-medium hover:bg-slate-50 flex items-center gap-2">
            <Eye className="w-4 h-4" /> Preview
          </button>
          <button className="px-4 py-2 bg-slate-800 text-white rounded-lg text-sm font-bold hover:bg-slate-900 flex items-center gap-2">
            <Save className="w-4 h-4" /> Simpan Draft
          </button>
          <button className="px-4 py-2 bg-indigo-600 text-white rounded-lg text-sm font-bold hover:bg-indigo-700 flex items-center gap-2">
            <Check className="w-4 h-4" /> Publish
          </button>
        </div>
      </div>

      <div className="flex gap-6 flex-1 overflow-hidden">
        <div className="w-48 shrink-0 flex flex-col gap-1">
          {tabs.map(t => (
            <button
              key={t.id}
              onClick={() => setActiveTab(t.id)}
              className={`px-4 py-2.5 rounded-xl text-left font-semibold text-xs transition-colors ${
                activeTab === t.id
                  ? 'bg-blue-600 text-white shadow-md'
                  : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
        <div className="flex-1 flex flex-col bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-4 shadow-sm">
          <label className="text-xs font-bold text-slate-700 dark:text-slate-300 mb-2">Konten Panduan</label>
          <textarea
            value={content}
            onChange={(e) => setContent(e.target.value)}
            placeholder="Tulis isi panduan atau dokumentasi sistem di sini..."
            className="flex-1 p-4 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-white text-sm focus:outline-none focus:border-blue-500 resize-none"
          />
        </div>
      </div>
    </div>
  );
}
export default EditorPanduan;
