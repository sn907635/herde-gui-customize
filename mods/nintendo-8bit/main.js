// Nintendo 8-bit layout UI mod, dispatched by props().role:
//   hud     top Famicom HUD bar (world badge, stage tabs, agent coins, panel/window buttons)
//   spaces  left WORLD SELECT list
//   agents  left PARTY STATUS RPG box
//   pane    pane header bar
//   footer  bottom NES controller bar

import { View, div } from "gpui-kit";
import { props } from "herdr";
import Hud from "./hud.js";
import { SpacesPanel, AgentsPanel } from "./sidebar.js";
import NesPane from "./pane.js";
import Footer from "./footer.js";
import Stage from "./stage.js";
import LevelEditor from "./level-editor.js";

const ROLES = {
  hud: Hud,
  spaces: SpacesPanel,
  agents: AgentsPanel,
  pane: NesPane,
  footer: Footer,
  stage: Stage,
  level_editor: LevelEditor,
};

export default class Nintendo8Bit extends View {
  init(p, cx) {
    const pr = props() ?? p ?? {};
    const roleName = pr.role ?? (pr.overlay ? "level_editor" : undefined);
    const Role = ROLES[roleName];
    this.role = Role ? new Role() : null;
    this.role?.init?.(pr, cx);
  }

  render(cx) {
    if (!this.role) return div().child(`nintendo-8bit: unknown role "${props()?.role}"`);
    return this.role.render(cx);
  }
}
