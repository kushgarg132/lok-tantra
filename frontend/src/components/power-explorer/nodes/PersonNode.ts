import type cytoscape from "cytoscape";
import type { Theme } from "../graph-model";
import { cardStyle, type NodeRegister } from "./card";

/** node-card-person: circle in the saffron register. The API emits no person nodes today (Story 1.3 node model). */
const PERSON: NodeRegister = { light: "#f97316", dark: "#fb923c" };

export function personNodeStyles(theme: Theme): cytoscape.StylesheetJson {
  return [{ selector: "node.person", style: { ...cardStyle(theme, "ellipse"), "border-color": PERSON[theme] } }];
}
