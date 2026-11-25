import Image from "next/image";

/**
 * FSudoLab mark + "FSudoPay" wordmark.
 * `light` is for dark backgrounds: the mark sits on a white chip so its navy side stays visible.
 */
export function Logo({ light = false, className = "" }: { light?: boolean; className?: string }) {
  return (
    <span className={`inline-flex items-center gap-2.5 ${className}`}>
      <span className={light ? "rounded-xl bg-white/95 p-1 shadow-lg shadow-ink/20" : ""}>
        <Image src="/logo.png" alt="" width={36} height={36} priority className="size-9" />
      </span>
      <span className={`wordmark text-2xl ${light ? "text-white" : "text-heading"}`}>
        FSudo<span className={light ? "text-lilac" : "text-violet"}>Pay</span>
      </span>
    </span>
  );
}
