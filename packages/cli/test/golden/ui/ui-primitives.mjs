import { template as _$template } from "@solidjs/web";
import { insert as _$insert } from "@solidjs/web";
import { memo as _$memo } from "@solidjs/web";
import { createComponent as _$createComponent } from "@solidjs/web";
import { spread as _$spread } from "@solidjs/web";
import { mergeProps as _$mergeProps } from "@solidjs/web";
import { ref as _$ref } from "@solidjs/web";
import { style as _$style } from "@solidjs/web";
import { setStyleProperty as _$setStyleProperty } from "@solidjs/web";
import { readShallow as _$readShallow } from "@solidjs/web";
import { className as _$className } from "@solidjs/web";
import { effect as _$effect } from "@solidjs/web";
import { setAttribute as _$setAttribute } from "@solidjs/web";
import { delegateEvents as _$delegateEvents } from "@solidjs/web";
var _tmpl$ = /* @__PURE__ */ _$template(`<div>`);
var _tmpl$2 = /* @__PURE__ */ _$template(`<img>`);
var _tmpl$3 = /* @__PURE__ */ _$template(`<button>`);
var _tmpl$4 = /* @__PURE__ */ _$template(`<input>`);
var _tmpl$5 = /* @__PURE__ */ _$template(`<div data-kiln-ui=virtual-list style=display:flex>`);
var _tmpl$6 = /* @__PURE__ */ _$template(`<div data-kiln-spacer=before>`);
var _tmpl$7 = /* @__PURE__ */ _$template(`<div data-kiln-spacer=after>`);
import "./ui-defaults.css";
import { Errored as SolidErrored, For as SolidFor, Show, createEffect, createMemo, createSignal, omit, onCleanup, untrack } from "solid-js";
import { Dynamic } from "@solidjs/web";
import { VirtualListEngine, createKilnInfiniteQuerySubscription, createKilnQuerySubscription, getKilnActiveRouter } from "@plasma-media/kiln-runtime-web";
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
export function Loading(props) {
	let hasLoaded = false;
	let lastView = null;
	onCleanup(() => {
		hasLoaded = false;
		lastView = null;
	});
	return _$createComponent(Show, {
		get when() {
			return !props.when;
		},
		get fallback() {
			return _$memo(() => {
				return !!(props.keepPrevious !== false && hasLoaded);
			})() ? lastView : props.fallback;
		},
		children: () => {
			hasLoaded = true;
			lastView = props.children;
			return lastView;
		}
	});
}
export function Errored(props) {
	const [dismissed, setDismissed] = createSignal(null);
	const [epoch, setEpoch] = createSignal(0);
	const renderFallback = (message, reset) => typeof props.fallback === "function" ? props.fallback(message, reset) : props.fallback;
	const activePropError = createMemo(() => {
		const err = props.error;
		if (!err) return null;
		return err === dismissed() ? null : err;
	});
	return _$createComponent(Show, {
		get when() {
			return activePropError();
		},
		get fallback() {
			return _$createComponent(Show, {
				get when() {
					return epoch() >= 0;
				},
				keyed: false,
				get children() {
					return _$createComponent(SolidErrored, {
						fallback: (err, solidReset) => renderFallback(err instanceof Error ? err.message : String(err), () => {
							setEpoch((n) => n + 1);
							props.onReset?.();
							solidReset();
						}),
						get children() {
							return props.children;
						}
					});
				}
			});
		},
		children: (err) => renderFallback(err(), () => {
			setDismissed(err());
			setEpoch((n) => n + 1);
			props.onReset?.();
		})
	});
}
export function VirtualList(props) {
	const horizontal = untrack(() => props.direction === "horizontal");
	const engine = new VirtualListEngine({
		items: untrack(() => props.items ?? []),
		keyed: untrack(() => props.keyed),
		contentType: untrack(() => props.contentType),
		direction: untrack(() => props.direction),
		itemSize: untrack(() => props.itemSize),
		estimatedItemSize: untrack(() => props.estimatedItemSize),
		overscan: untrack(() => props.overscan),
		viewportSize: 600
	});
	const [version, setVersion] = createSignal(0);
	let container;
	let reachEndForSize = -1;
	let detachContainer;
	const itemObservers = new Set();
	onCleanup(() => {
		detachContainer?.();
		for (const ro of itemObservers) ro.disconnect();
		itemObservers.clear();
	});
	const bump = () => setVersion((v) => v + 1);
	createEffect(() => props.items, (items) => {
		engine.setItems(items ?? []);
		if (container) {
			const snap = engine.snapshot();
			if (horizontal) container.scrollLeft = snap.scrollOffset;
			else container.scrollTop = snap.scrollOffset;
		}
		bump();
	});
	const snap = createMemo(() => {
		version();
		return engine.snapshot();
	});
	createEffect(() => snap(), (current) => {
		if (current.anchorKey !== null) props.onAnchorChange?.(current.anchorKey, current.anchorOffset);
		props.onVisibleKeys?.(current.mountedKeys);
		const total = (props.items ?? []).length;
		const prefetch = Math.max(1, props.prefetch ?? props.overscan ?? 2);
		if (total > 0 && current.endIndex >= total - 1 - prefetch && reachEndForSize !== total) {
			reachEndForSize = total;
			props.onReachEnd?.();
		}
	});
	const mount = (el) => {
		detachContainer?.();
		container = el;
		const updateViewport = () => {
			const size = horizontal ? el.clientWidth : el.clientHeight;
			if (size > 0) {
				const font = getComputedStyle(el).fontSize || "16px";
				engine.setViewport(size, `${el.clientWidth}x${el.clientHeight}@${font}`);
				if (props.anchorKey !== undefined) {
					const offset = engine.scrollToKey(String(props.anchorKey));
					if (offset !== null) {
						if (horizontal) el.scrollLeft = offset;
						else el.scrollTop = offset;
					}
				}
				bump();
			}
		};
		const onScroll = () => {
			engine.setScrollOffset(horizontal ? el.scrollLeft : el.scrollTop);
			bump();
		};
		el.addEventListener("scroll", onScroll, { passive: true });
		const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(updateViewport) : null;
		ro?.observe(el);
		updateViewport();
		detachContainer = () => {
			el.removeEventListener("scroll", onScroll);
			ro?.disconnect();
		};
	};
	const slot = untrack(() => props.children);
	var _el$8 = _tmpl$5();
	_$setStyleProperty(_el$8, "overflowX", horizontal ? "auto" : "hidden");
	_$setStyleProperty(_el$8, "overflowY", horizontal ? "hidden" : "auto");
	_$setStyleProperty(_el$8, "flexDirection", horizontal ? "row" : "column");
	_$ref(() => {
		return mount;
	}, _el$8);
	_$insert(_el$8, (() => {
		var _c$ = _$memo(() => {
			return !!(!snap().duplicateKey && snap().items.length > 0);
		});
		return () => {
			return _c$() ? [
				(() => {
					var _el$9 = _tmpl$6();
					_$effect(() => _$readShallow(horizontal ? {
						minWidth: snap().beforeSpacer + "px",
						flexShrink: 0
					} : {
						minHeight: snap().beforeSpacer + "px",
						flexShrink: 0
					}), (_v$, _$p) => {
						_$style(_el$9, _v$, _$p);
					});
					return _el$9;
				})(),
				_$createComponent(SolidFor, {
					get each() {
						return snap().items;
					},
					keyed: (entry) => entry.key,
					children: (entry) => {
						const item = () => entry().item;
						const index = () => entry().index;
						let itemRo;
						onCleanup(() => {
							if (itemRo) {
								itemRo.disconnect();
								itemObservers.delete(itemRo);
							}
						});
						var _el$11 = _tmpl$();
						_el$11._$$focusin = () => engine.setFocusRetention(entry().key);
						_$ref(() => {
							return (node) => {
								if (props.itemSize) return;
								itemRo = typeof ResizeObserver !== "undefined" ? new ResizeObserver(() => {
									const rect = node.getBoundingClientRect();
									const measured = horizontal ? rect.width : rect.height;
									if (engine.measure(entry().key, measured)) bump();
								}) : null;
								if (itemRo) {
									itemObservers.add(itemRo);
									itemRo.observe(node);
								}
							};
						}, _el$11);
						_$insert(_el$11, () => {
							return slot(item, index);
						});
						_$effect(() => {
							return {
								e: entry().key,
								t: entry().contentType
							};
						}, ({ e, t }, _p$) => {
							e !== _p$?.e && _$setAttribute(_el$11, "data-kiln-item-key", e);
							t !== _p$?.t && _$setAttribute(_el$11, "data-kiln-content-type", t);
						});
						return _el$11;
					}
				}),
				(() => {
					var _el$10 = _tmpl$7();
					_$effect(() => _$readShallow(horizontal ? {
						minWidth: snap().afterSpacer + "px",
						flexShrink: 0
					} : {
						minHeight: snap().afterSpacer + "px",
						flexShrink: 0
					}), (_v$, _$p) => {
						_$style(_el$10, _v$, _$p);
					});
					return _el$10;
				})()
			] : props.fallback;
		};
	})());
	_$effect(() => {
		return {
			e: props.id,
			t: _$readShallow(props.class)
		};
	}, ({ e, t }, _p$) => {
		e !== _p$?.e && _$setAttribute(_el$8, "id", e);
		_$className(_el$8, t, _p$?.t);
	});
	return _el$8;
}
export function useQuery(options) {
	let setState;
	const sub = createKilnQuerySubscription(options, (next) => setState?.(next));
	const [state, set] = createSignal(sub.initial);
	setState = set;
	onCleanup(sub.unsubscribe);
	return state;
}
export function useInfiniteQuery(options) {
	let setState;
	const sub = createKilnInfiniteQuerySubscription(options, (next) => setState?.(next));
	const [state, set] = createSignal(sub.initial);
	setState = set;
	onCleanup(sub.unsubscribe);
	return state;
}
export function useNavigate() {
	return (destination) => {
		const router = getKilnActiveRouter();
		router?.navigate(destination);
	};
}
export function useGoBack() {
	return () => getKilnActiveRouter()?.back() ?? false;
}
export function useBackHandler(handler, depth = 0) {
	const router = getKilnActiveRouter();
	if (!router) return;
	const dispose = router.useBackHandler(handler, depth);
	if (typeof dispose === "function") onCleanup(dispose);
}
export function useRouteParams() {
	const router = getKilnActiveRouter();
	const [params, setParams] = createSignal(router?.current.destination.params ?? {});
	if (router) {
		const unsub = router.subscribe((entry) => setParams(entry.destination.params ?? {}));
		onCleanup(unsub);
	}
	return params;
}
export function useRouteContext() {
	const router = getKilnActiveRouter();
	return {
		scrollAnchor: () => router?.current.context.scrollAnchor ?? null,
		focusKey: () => router?.current.context.focusKey ?? null,
		save(scrollAnchor, focusKey) {
			router?.saveContext({
				...scrollAnchor !== null ? { scrollAnchor } : {},
				...focusKey !== null ? { focusKey } : {}
			});
		}
	};
}
_$delegateEvents(["focusin"]);
