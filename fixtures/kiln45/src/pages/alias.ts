import { createFileRoute } from "@plasma-media/kiln";
import { Aliased } from "../Alias";

export const Route = createFileRoute("/alias")({ component: Aliased });
