import { useEffect, useState } from "react";
import { ACCESS_EVENT, DEFAULT_ACCESS, readAccess, type Access } from "./access";

/** The settings, kept current in a component. Defaults until the browser has said. */
export function useAccess(): Access {
  const [a, setA] = useState<Access>(DEFAULT_ACCESS);
  useEffect(() => {
    const update = () => setA(readAccess());
    update();
    window.addEventListener(ACCESS_EVENT, update);
    return () => window.removeEventListener(ACCESS_EVENT, update);
  }, []);
  return a;
}
