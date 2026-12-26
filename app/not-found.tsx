import Link from "next/link";
import { conversationNotFound } from "../lib/chat";

export default function NotFound() {
  return (
    <main className="workspace">
      <h1>{conversationNotFound}</h1>
      <Link href="/" prefetch={false}>Wróć do czatu</Link>
    </main>
  );
}
