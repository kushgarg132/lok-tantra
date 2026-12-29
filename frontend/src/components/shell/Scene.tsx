"use client";

import { useEffect, useState } from "react";

const SCENE_PATHS = ["/power", "/power-explorer", "/auth/signin"];

/** Home (which turns into /a/<slug> once answered), Power and sign-in; reading pages keep the plain ground. */
export const hasScene = (pathname: string) => pathname === "/" || pathname.startsWith("/a/") || SCENE_PATHS.includes(pathname);

/** The picture behind the page, and the lens that bends light at the edge of `glass-liquid` on Chromium desktops. */
export function Scene({ show }: { show: boolean }) {
  const [liquid, setLiquid] = useState(false);
  useEffect(() => {
    // Only Chromium runs an SVG filter as a backdrop-filter; elsewhere the property would be dropped or slow.
    if (!("userAgentData" in navigator) || !matchMedia("(pointer: fine)").matches) return;
    document.documentElement.dataset.liquid = "";
    setLiquid(true);
  }, []);
  return (
    <>
      {show && <div aria-hidden className="scene" />}
      {liquid && (
        <svg aria-hidden width="0" height="0" className="absolute">
          <filter id="lens" x="0" y="0" width="100%" height="100%">
            <feTurbulence type="fractalNoise" baseFrequency=".008 .02" numOctaves="1" seed="4" />
            <feGaussianBlur stdDeviation="3" result="map" />
            <feDisplacementMap in="SourceGraphic" in2="map" scale="46" xChannelSelector="R" yChannelSelector="G" />
          </filter>
        </svg>
      )}
    </>
  );
}
