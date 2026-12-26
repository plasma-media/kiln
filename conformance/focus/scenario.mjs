export async function run({ scenario: { screen, initial, steps }, domUrl, rowsUrl }) {
  const { createDomFocus } = await import(domUrl);
  const { FocusRows } = await import(rowsUrl);
  const root = document.createElement("main");
  document.body.style.margin = "0";
  document.body.append(root);
  const nodes = new Map();
  const targets = new Map(screen.targets.map(target => [target.id, target]));
  const routeOf = id => targets.get(id)?.route;
  const zoneOf = id => targets.get(id)?.zone;
  const startRoute = routeOf(initial.focus) ?? screen.targets[0].route;
  const history = [];
  const actions = [];
  const rows = new FocusRows(initial.visibleRows ?? [], Object.fromEntries(
    Object.entries(screen.zones).map(([zone, group]) => [zone,
      group.targets.filter(id => targets.get(id).initiallyMounted !== false)])));
  let snapshot = false;
  let exited = false;
  let effect;
  const { controller, register } = createDomFocus(root, screen.zones, screen.targets, startRoute, {
    holds: id => !!targets.get(id)?.menu,
    activate(id, long) {
      actions.push(long ? "menu:" + id : id);
      if (effect) controller.open(effect.openScope, effect.target);
    },
  });
  const mount = id => {
    if (nodes.has(id)) return;
    const target = targets.get(id);
    const element = document.createElement("div");
    element.dataset.target = id;
    element.setAttribute("role", "button");
    const [left, top, width, height] = target.rect;
    Object.assign(element.style, { position: "absolute", left: left + "px", top: top + "px", width: width + "px", height: height + "px" });
    root.append(element);
    const remove = register(id, element);
    nodes.set(id, { element, remove });
  };
  for (const target of screen.targets) {
    if (target.initiallyMounted !== false && screen.zones[target.zone].initiallyMounted !== false) mount(target.id);
  }
  controller.modality = initial.modality;
  controller.scope = initial.scope;
  controller.epoch = initial.epoch ?? 1;
  controller.revision = initial.revision ?? 0;
  for (const [zone, id] of Object.entries(initial.rowMemory ?? {})) {
    controller.memory.set(zone, controller.position(id));
  }
  if (initial.focus) controller.request(initial.focus);
  const key = (name, up = false, repeat = false) => {
    (document.activeElement === document.body ? root : document.activeElement)
      .dispatchEvent(new KeyboardEvent(up ? "keyup" : "keydown", { key: name, repeat, bubbles: true, cancelable: true }));
  };
  const arrow = direction => "Arrow" + direction[0].toUpperCase() + direction.slice(1);
  function publish(revision, loading = false) {
    const changes = Object.fromEntries(Object.keys(screen.zones).filter(zone => rows.order.includes(zone)
      || controller.rows.has(zone) && snapshotZones.has(zone)).map(zone => [zone, rows.rows[zone] ?? []]));
    for (const ids of Object.values(changes)) for (const id of ids) mount(id);
    controller.publish(changes, revision, loading);
  }
  const snapshotZones = new Set();
  function back(event) {
    controller.back(undefined, undefined, () => {
      if (history.length) return false;
      const focus = targets.get(controller.focus);
      const groups = Object.entries(screen.zones).filter(([, group]) => group.route === controller.route);
      const rail = groups.find(([, group]) => group.kind === "rail")?.[1];
      const start = groups.find(([, group]) => ["grid", "shelf"].includes(group.kind))?.[1];
      if (focus && screen.zones[focus.zone].kind === "rail") {
        if (controller.route === "home") {
          exited = true;
          controller.exit();
        } else {
          const home = Object.values(screen.zones).find(group => group.route === "home" && group.kind === "shelf");
          controller.switchRoute(home.route, home.entry ?? home.targets[0]);
        }
      } else {
        const entry = start?.entry ?? start?.targets[0];
        controller.request(entry && controller.focus !== entry ? entry : rail?.targets[0]);
      }
      return true;
    }, () => {
      const previous = history.pop();
      if (!previous) return false;
      for (const id of event.unmounted ?? []) {
        const node = nodes.get(id);
        node?.remove();
        node?.element.remove();
        nodes.delete(id);
      }
      controller.revision = event.revision ?? controller.revision;
      controller.switchRoute(previous.route, previous.id, previous.modality);
      return true;
    });
  }
  const rectIds = new Set(Object.keys(initial.rects ?? {}));
  function state() {
    const focus = document.activeElement?.dataset.target ?? null;
    if (focus !== controller.focus) throw new Error(`Native focus ${focus} != controller ${controller.focus}`);
    return {
      focus, modality: controller.modality,
      focusVisible: !!nodes.get(focus)?.element.hasAttribute("data-kiln-focus-visible"),
      scope: controller.scope, actions: [...actions], exited,
      column: controller.column, epoch: controller.epoch, revision: controller.revision,
      pending: controller.pending?.target ?? null, generation: controller.pending?.generation,
      scrollAnchor: controller.scrollAnchor, visibleRows: [...rows.order], visibleItems: rows.rows,
      deferredRows: [...rows.deferred], hover: controller.hover, active: controller.active, dpadAnchor: controller.dpadAnchor,
      rowMemory: Object.fromEntries([...controller.memory].map(([zone, value]) => [zone, value.id])),
      rects: Object.fromEntries([...rectIds].map(id => {
        const { x, y, width, height } = nodes.get(id).element.getBoundingClientRect();
        return [id, [x, y, width, height]];
      })),
    };
  }
  const trace = [state()];
  for (const { event } of steps) {
    effect = event.effect;
    switch (event.type) {
      case "arrow": key(arrow(event.direction), false, event.repeat); break;
      case "keyUp": key(arrow(event.key), true); break;
      case "okDown": key("Enter", false, event.repeat); break;
      case "okUp": key("Enter", true); break;
      case "hold": controller.hold(); break;
      case "back": back(event); break;
      case "navigate":
        history.push({ route: controller.route, id: controller.focus, modality: controller.modality });
        controller.switchRoute(event.route, event.target);
        break;
      case "placed":
        mount(event.target);
        controller.placed(event);
        break;
      case "snapshot":
        snapshot = true;
        for (const zone of event.rowOrder) snapshotZones.add(zone);
        rows.submit(event.rowOrder, event.rows, zoneOf(controller.focus), event.forced);
        publish(event.revision, event.loading);
        break;
      case "targetState": controller.updateTarget(event.target, { leaving: event.leaving }); break;
      case "pointerMove":
      case "pointerDown":
      case "touchDown":
      case "touchUp":
      case "touchCancel": {
        const element = nodes.get(event.target).element;
        const bounds = element.getBoundingClientRect();
        const touch = event.type.startsWith("touch");
        const kind = event.type.endsWith("Down") ? "down"
          : event.type.endsWith("Up") ? "up"
          : event.type.endsWith("Cancel") ? "cancel" : "move";
        element.dispatchEvent(new PointerEvent("pointer" + kind, {
          pointerType: touch ? "touch" : "mouse", pointerId: touch ? 2 : 1, isPrimary: true,
          clientX: bounds.x + bounds.width / 2, clientY: bounds.y + bounds.height / 2,
          bubbles: true, cancelable: true,
        }));
        break;
      }
      case "motionFrame": {
        const zone = screen.zones[zoneOf(event.target)];
        const row = document.createElement("div");
        const [x, y] = targets.get(zone.targets[0]).rect;
        Object.assign(row.style, { display: "flex", gap: "18px", position: "absolute", left: x + "px", top: y + "px" });
        const existing = nodes.get(event.target).element.parentElement;
        const parent = existing === root ? row : existing;
        if (parent === row) {
          root.append(row);
          for (const id of zone.targets) {
            const element = nodes.get(id).element;
            const focused = document.activeElement === element;
            element.style.position = "static";
            element.style.flexShrink = "0";
            row.append(element);
            if (focused) element.focus();
          }
        }
        const animation = nodes.get(event.target).element.animate(
          [{ width: event.fromValue + "px" }, { width: event.toValue + "px" }],
          { duration: event.durationMs, easing: event.easing, fill: "both" },
        );
        animation.pause();
        animation.currentTime = event.elapsedMs;
        break;
      }
      default: throw new Error("Unknown focus event: " + event.type);
    }
    if (snapshot && rows.deferred.length && event.type !== "snapshot") {
      rows.approach(zoneOf(controller.focus));
      publish(controller.revision);
    }
    trace.push(state());
  }
  return trace;
}
