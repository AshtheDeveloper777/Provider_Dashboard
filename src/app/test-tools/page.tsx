import { isTestToolsAuthenticated } from "@/lib/auth";
import { TestToolsConsole } from "@/components/TestToolsConsole";
import { TestToolsLogin } from "@/components/TestToolsLogin";

export const dynamic = "force-dynamic";

export default async function TestToolsPage() {
  const authenticated = await isTestToolsAuthenticated();

  if (!authenticated) {
    return <TestToolsLogin />;
  }

  return <TestToolsConsole />;
}
