import { createFileRoute } from "@plasma-media/kiln";
import { WindowAudit } from "../screens/WindowAudit";

export const Route = createFileRoute("/")({ component: WindowAudit });
