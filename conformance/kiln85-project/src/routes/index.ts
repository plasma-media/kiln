import { createFileRoute } from "@plasma-media/kiln";
import { IdentityAudit } from "../screens/IdentityAudit";

export const Route = createFileRoute("/")({ component: IdentityAudit, search: { from: "string?" } });
