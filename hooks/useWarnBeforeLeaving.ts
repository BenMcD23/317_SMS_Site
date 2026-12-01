"use client";

import { useEffect } from "react";

/**
 * While `unsaved` is true, a refresh or closing the tab asks first ("Leave
 * site? Changes you made may not be saved.") instead of silently dropping
 * typed work the server hasn't got. For forms that only save on a button;
 * the assessment sheets keep drafts instead (useAssessmentDraft).
 */
export function useWarnBeforeLeaving(unsaved: boolean) {
  useEffect(() => {
    if (!unsaved) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = ""; // older Safari and Chrome only ask when this is set
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [unsaved]);
}
