import { template as _$template } from "@solidjs/web";
import { insert as _$insert } from "@solidjs/web";
import { memo as _$memo } from "@solidjs/web";
import { createComponent as _$createComponent } from "@solidjs/web";
import { spread as _$spread } from "@solidjs/web";
import { mergeProps as _$mergeProps } from "@solidjs/web";
import { ref as _$ref } from "@solidjs/web";
var _tmpl$ = /* @__PURE__ */ _$template(`<div>`);
var _tmpl$2 = /* @__PURE__ */ _$template(`<img>`);
var _tmpl$3 = /* @__PURE__ */ _$template(`<button>`);
var _tmpl$4 = /* @__PURE__ */ _$template(`<input>`);
import "./ui-defaults.css";
import { For as SolidFor, createMemo, omit, onCleanup, untrack } from "solid-js";
import { Dynamic } from "@solidjs/web";
export function Box(props) {
	var _el$ = _tmpl$();
	_$spread(_el$, [{ "data-kiln-ui": "box" }, props], false);
	return _el$;
}
export function Text(props) {
	return _$createComponent(Dynamic, _$mergeProps({
		"data-kiln-ui": "",
		get component() {
			return _$memo(() => {
				return !!props.heading;
			})() ? "h" + props.heading : "span";
		}
	}, () => {
		return omit(props, "heading");
	}));
}
export function Image(props) {
	var _el$2 = _tmpl$2();
	_$spread(_el$2, [{
		"data-kiln-ui": "",
		alt: ""
	}, props], false);
	return _el$2;
}
export function Button(props) {
	const active = new Set();
	onCleanup(() => {
		for (const controller of active) controller.abort();
		active.clear();
	});
	function activate() {
		if (!props.onClick) return;
		const controller = new AbortController();
		active.add(controller);
		try {
			Promise.resolve(props.onClick(controller.signal)).catch((error) => {
				if (!controller.signal.aborted) throw error;
			}).finally(() => active.delete(controller));
		} catch (error) {
			active.delete(controller);
			throw error;
		}
	}
	let mounted;
	onCleanup(() => mounted?.removeEventListener("kiln-activate", activate));
	function mount(element) {
		mounted = element;
		element.addEventListener("kiln-activate", activate);
		untrack(() => props.ref?.(element));
	}
	var _el$3 = _tmpl$3();
	_$spread(_el$3, [
		{
			"data-kiln-ui": "",
			type: "button"
		},
		() => {
			return omit(props, "onClick", "ref");
		},
		{ onClick: (event) => {
			if (!event.defaultPrevented) activate();
		} }
	], true);
	var _ref$ = mount;
	typeof _ref$ === "function" || Array.isArray(_ref$) ? _$ref(() => {
		return _ref$;
	}, _el$3) : mount = _el$3;
	_$insert(_el$3, () => {
		return props.children ?? props.title;
	});
	return _el$3;
}
export function Input(props) {
	var _el$4 = _tmpl$4();
	_$spread(_el$4, [
		{ "data-kiln-ui": "" },
		() => {
			return omit(props, "onInput", "onSubmit");
		},
		{
			onInput: (event) => props.onInput?.(event.currentTarget.value),
			onKeyDown: (event) => {
				if (event.key === "Enter" && !event.isComposing) props.onSubmit?.(event.currentTarget.value);
			}
		}
	], false);
	return _el$4;
}
export function Scroll(props) {
	var _el$5 = _tmpl$();
	_$spread(_el$5, [
		{ "data-kiln-ui": "" },
		() => {
			return omit(props, "direction");
		},
		{ get style() {
			return {
				overflowX: props.direction === "horizontal" ? "auto" : "hidden",
				overflowY: props.direction === "horizontal" ? "hidden" : "auto"
			};
		} }
	], false);
	return _el$5;
}
export function Overlay(props) {
	var _el$6 = _tmpl$();
	_$spread(_el$6, [
		{ "data-kiln-ui": "" },
		() => {
			return omit(props, "modal");
		},
		{
			get role() {
				return props.modal ? "dialog" : undefined;
			},
			get "aria-modal"() {
				return props.modal || undefined;
			},
			style: {
				position: "absolute",
				inset: 0
			}
		}
	], false);
	return _el$6;
}
export function FocusGroup(props) {
	var _el$7 = _tmpl$();
	_$spread(_el$7, [{
		"data-kiln-ui": "focus",
		role: "group"
	}, props], false);
	return _el$7;
}
export function For(props) {
	const each = createMemo(() => {
		const items = props.each;
		if (!items || props.keyed === false) return items;
		const keys = new Set();
		for (const item of items) {
			const key = typeof props.keyed === "function" ? props.keyed(item) : item;
			if (keys.has(key)) {
				console.error("K201: duplicate list key");
				return [];
			}
			keys.add(key);
		}
		return items;
	});
	const keyed = untrack(() => props.keyed);
	const children = untrack(() => props.children);
	return _$createComponent(SolidFor, {
		get each() {
			return each();
		},
		keyed,
		get fallback() {
			return props.fallback;
		},
		children
	});
}
