"use client";

import Link, { useLinkStatus } from "next/link";
import { createPortal } from "react-dom";
import type { ComponentProps } from "react";

// Wskaźnik pozostaje widoczny, gdy na telefonie po kliknięciu chowa się menu.
function PendingLink() {
  const { pending } = useLinkStatus();
  return pending ? createPortal(
    <div className="page-pending" role="status">Wczytuję stronę…</div>, document.body,
  ) : null;
}

export default function PageLink({ children, ...props }: ComponentProps<typeof Link>) {
  return <Link {...props}>{children}<PendingLink /></Link>;
}
