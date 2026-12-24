import { template as _$template } from "@solidjs/web";
import { spread as _$spread } from "@solidjs/web";
import { ref as _$ref } from "@solidjs/web";
var _tmpl$ = /* @__PURE__ */ _$template(`<div>`);
import { createEffect, omit, onCleanup } from "solid-js";
import { registerKilnFocusGroup } from "@plasma-media/kiln-runtime-web";
export function FocusGroup(props) {
	let group;
	onCleanup(() => group?.dispose());
	// Applied after the element is made. Every prop is read here, so the group stays as the screen has it now.
	createEffect(() => ({
		id: props.id,
		kind: props.kind,
		targets: props.targets && [...props.targets],
		left: props.left,
		right: props.right,
		up: props.up,
		down: props.down,
		entry: props.entry,
		initialFocus: props.initialFocus,
		listId: props.listId,
		outerListId: props.outerListId,
		outerKey: props.outerKey
	}), (data) => group?.set(data));
	var _el$ = _tmpl$();
	_$spread(_el$, [{
		"data-kiln-ui": "focus",
		role: "group",
		get "data-kiln-focus-zone"() {
			return props.id;
		},
		get "data-kiln-focus-kind"() {
			return props.kind;
		}
	}, () => {
		return omit(props, "kind", "targets", "left", "right", "up", "down", "entry", "initialFocus", "listId", "outerListId", "outerKey");
	}], false);
	_$ref(() => {
		return (element) => {
			group = registerKilnFocusGroup(element);
		};
	}, _el$);
	return _el$;
}
