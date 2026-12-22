import { useEffect, useState, type Dispatch, type SetStateAction } from "react";

/**
 * Short-lived status feedback for successful and informational actions.
 * Errors should use their own state so they remain visible until resolved.
 */
export function useAutoDismissMessage(duration = 4000): [string, Dispatch<SetStateAction<string>>] {
  const [message, setMessage] = useState("");

  useEffect(() => {
    if (!message) return;
    const timeout = window.setTimeout(() => setMessage(""), duration);
    return () => window.clearTimeout(timeout);
  }, [message, duration]);

  return [message, setMessage];
}
