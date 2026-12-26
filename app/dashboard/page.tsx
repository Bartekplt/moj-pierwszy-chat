import { requirePageSession } from "../../lib/server/page-auth.ts";
import { travelToday } from "../../lib/server/travel-dashboard.ts";
import TravelDashboard from "./travel-dashboard";

export const dynamic = "force-dynamic";

export const metadata = { title: "Asystent podróży | Mój chatbot" };

export default async function DashboardPage() {
  await requirePageSession("/dashboard");
  return <TravelDashboard today={travelToday()} />;
}
