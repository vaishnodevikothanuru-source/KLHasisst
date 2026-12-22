import React, { useEffect, useRef, useState } from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import {
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  FileText,
  Loader2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { getDocumentUrl } from '../services/api.js';

pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrl;

export default function PDFViewer({
  open,
  onClose,
  documents = [],
  activeCitation,
}) {
  const canvasRef = useRef(null);
  const renderTaskRef = useRef(null);
  const activePdfRef = useRef(null);

  const [selectedDoc, setSelectedDoc] = useState('');
  const [pdfDoc, setPdfDoc] = useState(null);
  const [numPages, setNumPages] = useState(0);
  const [pageNumber, setPageNumber] = useState(1);
  const [pageInput, setPageInput] = useState('1');
  const [scale, setScale] = useState(1.1);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  // Sync selected document & page whenever user clicks a citation (including re-clicking the same citation)
  useEffect(() => {
    if (activeCitation?.document) {
      setSelectedDoc(activeCitation.document);
      if (activeCitation.page) {
        setPageNumber(activeCitation.page);
        setPageInput(String(activeCitation.page));
      }
    }
  }, [activeCitation?.document, activeCitation?.page, activeCitation?.requestedAt]);

  // Keep a valid default document selected when available
  useEffect(() => {
    if (documents.length === 0) {
      setSelectedDoc('');
      return;
    }
    if (!selectedDoc || !documents.some((doc) => doc.filename === selectedDoc)) {
      if (!activeCitation?.document) {
        setSelectedDoc(documents[0].filename);
      }
    }
  }, [documents, selectedDoc, activeCitation?.document]);

  // Load PDF document when viewer is open & filename changes
  useEffect(() => {
    if (!open || !selectedDoc) return undefined;

    let cancelled = false;
    setLoading(true);
    setError('');

    if (activePdfRef.current) {
      activePdfRef.current.destroy?.();
      activePdfRef.current = null;
      setPdfDoc(null);
      setNumPages(0);
    }

    const url = getDocumentUrl(selectedDoc);
    const loadingTask = pdfjsLib.getDocument(url);

    loadingTask.promise
      .then((loadedPdf) => {
        if (cancelled) {
          loadedPdf.destroy?.();
          return;
        }
        activePdfRef.current = loadedPdf;
        setPdfDoc(loadedPdf);
        setNumPages(loadedPdf.numPages);
        setPageNumber((prev) => Math.min(Math.max(1, prev), loadedPdf.numPages));
        setLoading(false);
      })
      .catch((err) => {
        if (cancelled) return;
        setPdfDoc(null);
        setNumPages(0);
        setError(err?.message || `Unable to load ${selectedDoc}`);
        setLoading(false);
      });

    return () => {
      cancelled = true;
      loadingTask.destroy?.();
    };
  }, [open, selectedDoc]);

  // Destroy loaded PDF on unmount
  useEffect(() => {
    return () => {
      renderTaskRef.current?.cancel?.();
      activePdfRef.current?.destroy?.();
      activePdfRef.current = null;
    };
  }, []);

  // Render active page to canvas
  useEffect(() => {
    if (!open || !pdfDoc || !canvasRef.current) return undefined;

    let cancelled = false;
    if (renderTaskRef.current) {
      renderTaskRef.current.cancel();
      renderTaskRef.current = null;
    }

    const safePage = Math.min(Math.max(1, pageNumber), pdfDoc.numPages);
    setPageInput(String(safePage));

    pdfDoc
      .getPage(safePage)
      .then((page) => {
        if (cancelled || !canvasRef.current) return;

        const viewport = page.getViewport({ scale });
        const canvas = canvasRef.current;
        const context = canvas.getContext('2d');
        if (!context) return;
        const outputScale = window.devicePixelRatio || 1;

        canvas.width = Math.floor(viewport.width * outputScale);
        canvas.height = Math.floor(viewport.height * outputScale);
        canvas.style.width = `${Math.floor(viewport.width)}px`;
        canvas.style.height = `${Math.floor(viewport.height)}px`;

        const task = page.render({
          canvasContext: context,
          transform: outputScale !== 1 ? [outputScale, 0, 0, outputScale, 0, 0] : null,
          viewport,
        });
        renderTaskRef.current = task;

        task.promise.catch((err) => {
          if (!cancelled && err?.name !== 'RenderingCancelledException') {
            setError(err?.message || `Failed to render page ${safePage}.`);
          }
        });
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err?.message || `Failed to load page ${safePage}.`);
        }
      });

    return () => {
      cancelled = true;
      if (renderTaskRef.current) {
        renderTaskRef.current.cancel();
        renderTaskRef.current = null;
      }
    };
  }, [open, pdfDoc, pageNumber, scale]);

  if (!open) return null;

  const commitPageInput = () => {
    const parsed = parseInt(pageInput, 10);
    if (!Number.isNaN(parsed) && parsed >= 1 && parsed <= numPages) {
      setPageNumber(parsed);
    } else {
      setPageInput(String(pageNumber));
    }
  };

  return (
    <aside className="fixed inset-0 z-50 xl:static xl:inset-auto xl:z-20 w-full xl:w-[46%] xl:max-w-[680px] shrink-0 flex flex-col bg-slate-100 dark:bg-navy-900 border-l border-slate-200 dark:border-white/[0.08] shadow-2xl xl:shadow-none">
      {/* Top toolbar */}
      <div className="shrink-0 h-16 px-3.5 flex items-center justify-between gap-2 border-b border-slate-200 dark:border-white/[0.08] bg-white dark:bg-navy-950/90">
        <div className="flex items-center gap-2 min-w-0">
          <FileText className="w-4 h-4 text-violet-500 dark:text-violet-400 shrink-0" />
          {documents.length > 1 ? (
            <select
              value={selectedDoc}
              onChange={(e) => {
                setSelectedDoc(e.target.value);
                setPageNumber(1);
              }}
              className="text-xs font-semibold bg-slate-100 dark:bg-navy-800 text-slate-800 dark:text-slate-100 px-2 py-1.5 rounded-lg border border-slate-200 dark:border-white/10 truncate max-w-[210px] focus:outline-none"
            >
              {documents.map((doc) => (
                <option
                  key={doc.filename}
                  value={doc.filename}
                  className="bg-white dark:bg-navy-900 text-slate-900 dark:text-slate-100"
                >
                  {doc.filename}
                </option>
              ))}
            </select>
          ) : (
            <span className="text-xs font-semibold text-slate-800 dark:text-slate-100 truncate">
              {selectedDoc || 'Source PDF Viewer'}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {selectedDoc && (
            <a
              href={`${getDocumentUrl(selectedDoc)}#page=${pageNumber}`}
              target="_blank"
              rel="noreferrer"
              className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-white/5"
              title="Open PDF in new tab"
              aria-label="Open PDF in new tab"
            >
              <ExternalLink className="w-4 h-4" />
            </a>
          )}
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-white/5"
            aria-label="Close PDF viewer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Cited section banner */}
      {activeCitation && activeCitation.document === selectedDoc && (
        <div className="shrink-0 px-3.5 py-2 bg-violet-500/10 border-b border-violet-500/20 text-[11.5px] text-violet-800 dark:text-violet-200 flex items-center justify-between gap-2">
          <span className="truncate">
            <strong>Cited Section:</strong> {activeCitation.section}
          </span>
          <span className="shrink-0 font-mono text-[11px] px-1.5 py-0.5 rounded bg-violet-500/20">
            p.{activeCitation.page}
          </span>
        </div>
      )}

      {/* Navigation & zoom bar */}
      {numPages > 0 && (
        <div className="shrink-0 px-3.5 py-2 flex items-center justify-between gap-2 border-b border-slate-200 dark:border-white/[0.06] bg-white/60 dark:bg-navy-900/90 text-xs">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={pageNumber <= 1}
              onClick={() => setPageNumber((p) => Math.max(1, p - 1))}
              className="p-1 rounded-md border border-slate-200 dark:border-white/10 disabled:opacity-40 hover:bg-slate-100 dark:hover:bg-white/5"
              aria-label="Previous page"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
            <input
              type="text"
              inputMode="numeric"
              value={pageInput}
              onChange={(e) => setPageInput(e.target.value)}
              onBlur={commitPageInput}
              onKeyDown={(e) => e.key === 'Enter' && commitPageInput()}
              className="w-11 text-center font-mono py-0.5 rounded-md bg-white dark:bg-navy-800 border border-slate-200 dark:border-white/10 text-slate-800 dark:text-slate-100 focus:outline-none focus:border-violet-500"
              aria-label="Current page"
            />
            <span className="text-slate-500 dark:text-slate-400 font-mono">/ {numPages}</span>
            <button
              type="button"
              disabled={pageNumber >= numPages}
              onClick={() => setPageNumber((p) => Math.min(numPages, p + 1))}
              className="p-1 rounded-md border border-slate-200 dark:border-white/10 disabled:opacity-40 hover:bg-slate-100 dark:hover:bg-white/5"
              aria-label="Next page"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setScale((s) => Math.max(0.6, Number((s - 0.15).toFixed(2))))}
              className="p-1 rounded-md border border-slate-200 dark:border-white/10 hover:bg-slate-100 dark:hover:bg-white/5"
              aria-label="Zoom out"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <span className="w-11 text-center font-mono text-slate-600 dark:text-slate-300">
              {Math.round(scale * 100)}%
            </span>
            <button
              type="button"
              onClick={() => setScale((s) => Math.min(2.2, Number((s + 0.15).toFixed(2))))}
              className="p-1 rounded-md border border-slate-200 dark:border-white/10 hover:bg-slate-100 dark:hover:bg-white/5"
              aria-label="Zoom in"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* PDF canvas area */}
      <div className="flex-1 overflow-auto p-4 flex flex-col">
        {documents.length === 0 ? (
          <div className="m-auto text-center max-w-xs p-6 rounded-2xl glass-panel">
            <FileText className="w-10 h-10 mx-auto text-slate-400 mb-3" />
            <h3 className="text-sm font-semibold text-slate-800 dark:text-white">
              No PDFs Uploaded Yet
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1.5 leading-relaxed">
              Place <code className="font-mono text-violet-400">KLH_Document.pdf</code> inside{' '}
              <code className="font-mono">backend/data/</code> and run ingestion to view cited pages here.
            </p>
          </div>
        ) : loading ? (
          <div className="m-auto flex flex-col items-center gap-2 text-slate-500 dark:text-slate-400">
            <Loader2 className="w-6 h-6 animate-spin text-violet-500" />
            <span className="text-xs">Rendering {selectedDoc}...</span>
          </div>
        ) : error ? (
          <div className="m-auto text-center max-w-xs p-5 rounded-2xl bg-rose-500/10 border border-rose-500/25">
            <AlertCircle className="w-8 h-8 mx-auto text-rose-500 mb-2" />
            <div className="text-xs font-medium text-rose-700 dark:text-rose-200">{error}</div>
          </div>
        ) : (
          <div className="mx-auto shrink-0">
            <canvas
              ref={canvasRef}
              className="rounded-lg shadow-xl border border-slate-300/60 dark:border-white/10 bg-white block"
            />
          </div>
        )}
      </div>
    </aside>
  );
}
