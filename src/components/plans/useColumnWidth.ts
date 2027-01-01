import { useEffect, useRef, useState, type RefObject } from "react";

/** Width of one column of a grid, following resizes and folds (0 before it is laid out). */
export function useColumnWidth<T extends HTMLElement>(): [RefObject<T>, number] {
  const ref = useRef<T>(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const read = () => setW(Math.round(parseFloat(window.getComputedStyle(el).gridTemplateColumns) || el.getBoundingClientRect().width));
    read();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w];
}
