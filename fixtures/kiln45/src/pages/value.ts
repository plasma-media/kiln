import { createFileRoute } from "@plasma-media/kiln";
import Value from "../Value";

export const Route = createFileRoute("/value")({ component: Value });
