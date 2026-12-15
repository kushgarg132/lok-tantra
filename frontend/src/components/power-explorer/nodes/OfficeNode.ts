import type cytoscape from "cytoscape";
import type { Theme } from "../graph-model";
import { cardStyle, type NodeRegister } from "./card";

/** node-card-office: rounded square in the navy register; Institutions use the same card in the chakra register. */
const OFFICE: NodeRegister = { light: "#000080", dark: "#93c5fd" };
const INSTITUTION: NodeRegister = { light: "#046a38", dark: "#34d399" };

export function officeNodeStyles(theme: Theme): cytoscape.StylesheetJson {
  return [
    { selector: "node.office", style: { ...cardStyle(theme, "round-rectangle"), "border-color": OFFICE[theme] } },
    { selector: "node.institution", style: { ...cardStyle(theme, "round-rectangle"), "border-color": INSTITUTION[theme] } },
  ];
}
