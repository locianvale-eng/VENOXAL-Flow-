import { useCallback, useEffect, useState } from 'react';

/** Short status message shown at the top of every view. */
export function useToast() {
  const [notice, setNotice] = useState<string | null>(null);

  const showToast = useCallback((msg: string) => {
    setNotice(msg);
  }, []);

  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), 2600);
    return () => clearTimeout(t);
  }, [notice]);

  return { notice, showToast };
}

export function Toast({ notice }: { notice: string | null }) {
  if (!notice) return null;
  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed top-16 left-1/2 -translate-x-1/2 z-[60] px-4 py-2 rounded-xl bg-[#1C202B] border border-[#FF4D33]/60 text-xs font-semibold text-white shadow-2xl pointer-events-none"
    >
      {notice}
    </div>
  );
}
