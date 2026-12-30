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
var _tmpl$ = /* @__PURE__ */ _$template(`<button>`);
var _tmpl$2 = /* @__PURE__ */ _$template(`<input>`);
var _tmpl$3 = /* @__PURE__ */ _$template(`<div data-kiln-ui=virtual-list style=position:relative;display:flex;overflow-anchor:none>`);
var _tmpl$4 = /* @__PURE__ */ _$template(`<div data-kiln-spacer=before>`);
var _tmpl$5 = /* @__PURE__ */ _$template(`<div data-kiln-spacer=after>`);
var _tmpl$6 = /* @__PURE__ */ _$template(`<div>`);
import "./ui-defaults.css";
import { Errored as SolidErrored, For as SolidFor, Show, createEffect, createMemo, createSignal, omit, onCleanup, untrack, useContext as usePageContext } from "solid-js";
import { KilnPage } from "./ui-page.mjs";
import { Dynamic } from "@solidjs/web";
import { VirtualListEngine, createKilnInfiniteQuerySubscription, createKilnQuerySubscription, getDomNestedFocus, getKilnActiveRouter, installKilnScroll, kilnAtFocusedSnap, kilnDefersScrollOffset, kilnInstantly, kilnOwnsScrollOffset, recordDomNestedFocus, registerDomVirtualList, registerKilnBackHandler } from "@plasma-media/kiln-runtime-web";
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
	var _el$ = _tmpl$();
	_$spread(_el$, [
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
	}, _el$) : mount = _el$;
	_$insert(_el$, () => {
		return props.children;
	});
	return _el$;
}
import { flush } from "solid-js";
export function Input(props) {
	// A controlled field shows `value`, also in the middle of a composed word; an accepted text is not
	// touched. The caret stays when the text before it is unchanged, otherwise as many characters
	// stay after it. `KilnInput` on Compose does the same.
	function showValue(element, typed, caret) {
		const value = untrack(() => props.value);
		if (value == null) return;
		if (element.value !== value) element.value = value;
		if (value === typed) return;
		const at = value.startsWith(typed.slice(0, caret)) ? caret : Math.max(0, value.length - (typed.length - caret));
		element.setSelectionRange(at, at);
	}
	var _el$2 = _tmpl$2();
	_$spread(_el$2, [
		{ "data-kiln-ui": "" },
		() => {
			return omit(props, "onInput", "onSubmit");
		},
		{
			onInput: (event) => {
				const handler = props.onInput;
				if (!handler) return;
				const element = event.currentTarget;
				const typed = element.value;
				const caret = element.selectionEnd;
				try {
					handler(typed);
				} finally {
					// Solid applies writes later: the answer is read after them.
					flush();
					showValue(element, typed, caret);
				}
			},
			onKeyDown: (event) => {
				if (event.key === "Enter" && !event.isComposing) props.onSubmit?.(event.currentTarget.value);
			}
		}
	], false);
	return _el$2;
}
export function Scroll(props) {
	const horizontal = untrack(() => props.direction === "x");
	return _$createComponent(Dynamic, _$mergeProps({
		"data-kiln-ui": "",
		get "data-kiln-scroll"() {
			return props.direction;
		},
		get component() {
			return untrack(() => props.tag);
		}
	}, () => {
		return omit(props, "tag", "direction", "ref", "style");
	}, {
		ref: (element) => {
			// Not element.ownerDocument: a cloned template still belongs to the inert document here.
			installKilnScroll(document);
			untrack(() => props.ref?.(element));
		},
		get style() {
			return {
				...props.style ?? {},
				"overflow-x": horizontal ? "auto" : "hidden",
				"overflow-y": horizontal ? "hidden" : "auto"
			};
		}
	}));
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
	const showContent = createMemo(() => {
		if (!props.when) {
			hasLoaded = true;
			return true;
		}
		return props.keepPrevious !== false && hasLoaded;
	});
	onCleanup(() => {
		hasLoaded = false;
	});
	return _$createComponent(Show, {
		get when() {
			return showContent();
		},
		get fallback() {
			return props.fallback;
		},
		get children() {
			return props.children;
		}
	});
}
export function Errored(props) {
	const [dismissed, setDismissed] = createSignal(null);
	const [epoch, setEpoch] = createSignal(0);
	const renderFallback = (message, reset) => typeof props.fallback === "function" ? props.fallback(message, reset) : props.fallback;
	createEffect(() => props.error, (err) => {
		if (!err) setDismissed(null);
	});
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
						fallback: (caught, solidReset) => {
							// Solid 2 gives the error as an accessor.
							const err = typeof caught === "function" ? untrack(caught) : caught;
							return renderFallback(err instanceof Error ? err.message : String(err), () => {
								setEpoch((n) => n + 1);
								props.onReset?.();
								solidReset();
							});
						},
						get children() {
							return props.children;
						}
					});
				}
			});
		},
		children: (err) => {
			const message = untrack(err);
			return renderFallback(message, () => {
				setDismissed(message);
				setEpoch((n) => n + 1);
				props.onReset?.();
			});
		}
	});
}
// The same keys in the same order.
const sameKeys = (a, b) => a.length === b.length && a.every((key, i) => key === b[i]);
// What places a card in the list, apart from what it shows.
const sameBox = (a, b) => a.type === b.type && a.retained === b.retained && a.offset === b.offset;
export function VirtualList(props) {
	const horizontal = untrack(() => props.direction === "horizontal");
	const fixedItemSize = untrack(() => props.itemSize && props.itemSize > 0 ? props.itemSize : undefined);
	const engine = new VirtualListEngine({
		items: untrack(() => props.items ?? []),
		keyed: untrack(() => props.keyed),
		contentType: untrack(() => props.contentType),
		direction: untrack(() => props.direction),
		itemSize: fixedItemSize,
		estimatedItemSize: untrack(() => props.estimatedItemSize),
		overscan: untrack(() => props.overscan),
		viewportSize: 600
	});
	const [version, setVersion] = createSignal(0);
	let container;
	let reachEndForSize = -1;
	// Until the box is measured the window is guessed: what is in view in it is not known.
	let boxMeasured = false;
	let detachContainer;
	let unregisterList;
	let restoredRouteId = null;
	let pendingScrollOffset = null;
	const itemObservers = new Set();
	onCleanup(() => {
		detachContainer?.();
		unregisterList?.();
		for (const ro of itemObservers) ro.disconnect();
		itemObservers.clear();
	});
	const bump = () => setVersion((v) => v + 1);
	// Instant whatever `scroll-behavior` says: these writes keep a place, they are not a movement.
	const applyScrollOffset = (offset) => {
		if (!container) return;
		container.scrollTo({
			[horizontal ? "left" : "top"]: offset,
			behavior: "instant"
		});
	};
	const scheduleScrollOffset = (offset) => {
		pendingScrollOffset = offset;
	};
	// The list writes only what it changed itself: a position read back would cut a smooth scroll.
	const keepingPlace = (change) => {
		const before = engine.snapshot().scrollOffset;
		change();
		const after = engine.snapshot().scrollOffset;
		if (after !== before && !(container && kilnOwnsScrollOffset(container))) scheduleScrollOffset(after);
	};
	let pendingShift = 0;
	// The position as the last scroll event had it: what it was before the layout changed.
	let seen = 0;
	const tryFocusElement = (el) => {
		if (!el || typeof el.focus !== "function") return false;
		// The page must not scroll: the Kiln containers place the element (scroll-snap.ts).
		el.focus({ preventScroll: true });
		return document.activeElement === el || el.contains(document.activeElement);
	};
	const focusExactKey = (key) => {
		if (!container) return null;
		const snapNow = engine.snapshot();
		if (!snapNow.mountedKeys.includes(key)) return null;
		const direct = document.getElementById(key);
		if (direct && container.contains(direct) && tryFocusElement(direct)) return key;
		const wrapper = container.querySelector(`[data-kiln-item-key="${CSS.escape(key)}"]`);
		if (!wrapper) return null;
		const candidates = wrapper.querySelectorAll("button:not([disabled]), input:not([disabled]), a[href], [tabindex]:not([tabindex='-1'])");
		for (const candidate of candidates) {
			if (tryFocusElement(candidate)) return key;
		}
		return tryFocusElement(wrapper) ? key : null;
	};
	const focusItemOrNeighbor = (targetKey) => {
		const exact = focusExactKey(targetKey);
		if (exact !== null) return exact;
		const keys = engine.snapshot().mountedKeys;
		for (const key of keys) {
			if (key === targetKey) continue;
			const focused = focusExactKey(key);
			if (focused !== null) return focused;
		}
		return null;
	};
	const tryRestoreFocus = () => {
		const router = getKilnActiveRouter();
		const entry = router?.current;
		if (!entry || !container) return;
		if (getDomNestedFocus(entry.id)) return;
		const targetFocus = entry.context.focusKey;
		if (!targetFocus || restoredRouteId === entry.id) return;
		const anchor = untrack(() => props.anchorKey) ?? targetFocus;
		const offset = engine.scrollToKey(String(anchor));
		if (offset !== null) {
			scheduleScrollOffset(offset);
			bump();
		}
		if (engine.snapshot().mountedKeys.length === 0) return;
		restoredRouteId = entry.id;
		queueMicrotask(() => {
			if (!container?.isConnected) return;
			if (document.activeElement && container.contains(document.activeElement)) return;
			kilnInstantly(() => focusItemOrNeighbor(String(targetFocus)));
		});
	};
	createEffect(() => props.items, (items) => {
		keepingPlace(() => engine.setItems(items ?? []));
		bump();
		tryRestoreFocus();
	});
	const snap = createMemo(() => {
		version();
		return engine.snapshot();
	});
	// Every event of the list makes a new snapshot; each part of the page follows only its piece of it.
	const byKey = createMemo(() => new Map(snap().items.map((entry) => [entry.key, entry])));
	const keys = createMemo(() => snap().mountedKeys, { equals: sameKeys });
	const filled = createMemo(() => !snap().duplicateKey && snap().items.length > 0);
	const beforeSpacer = createMemo(() => snap().beforeSpacer);
	const afterSpacer = createMemo(() => snap().afterSpacer);
	// What the screen was told last: a scroll which changes neither is not news.
	let toldKeys, toldAnchor, toldOffset;
	createEffect(() => ({
		current: snap(),
		total: (props.items ?? []).length,
		prefetch: Math.max(1, props.prefetch ?? props.overscan ?? 2)
	}), ({ current, total, prefetch }) => {
		untrack(() => {
			if (pendingScrollOffset !== null) {
				const target = pendingScrollOffset;
				pendingScrollOffset = null;
				queueMicrotask(() => applyScrollOffset(target));
			}
			if (pendingShift !== 0) {
				const shift = pendingShift;
				pendingShift = 0;
				queueMicrotask(() => {
					if (!container || kilnOwnsScrollOffset(container)) return;
					const read = () => horizontal ? container.scrollLeft : container.scrollTop;
					if (kilnAtFocusedSnap(container, horizontal)) {
						seen = read();
						engine.setScrollOffset(seen);
						bump();
						return;
					}
					// A snapping browser may already have moved with the element it is snapped to.
					const goal = read() !== seen && Math.abs(read() - seen - shift) < 1 ? read() : read() + shift;
					applyScrollOffset(goal);
					seen = read();
					// The browser rounds the position: what it dropped goes with the next shift. More than
					// a pixel means the end of the content, which is not a debt.
					const rest = goal - read();
					if (Math.abs(rest) < 1) pendingShift += rest;
				});
			}
			if (current.anchorKey !== null && props.onAnchorChange && (current.anchorKey !== toldAnchor || current.anchorOffset !== toldOffset)) {
				toldAnchor = current.anchorKey;
				toldOffset = current.anchorOffset;
				props.onAnchorChange(current.anchorKey, current.anchorOffset);
			}
			if (props.onVisibleKeys && !(toldKeys && sameKeys(toldKeys, current.mountedKeys))) {
				toldKeys = current.mountedKeys;
				props.onVisibleKeys(current.mountedKeys);
			}
			if (boxMeasured && total > 0 && current.lastVisible >= total - 1 - prefetch && reachEndForSize !== total) {
				reachEndForSize = total;
				props.onReachEnd?.();
			}
		});
	});
	const mount = (el) => {
		detachContainer?.();
		unregisterList?.();
		container = el;
		installKilnScroll(document);
		const listId = untrack(() => props.id);
		if (listId) {
			unregisterList = registerDomVirtualList(listId, {
				scrollToKey(key) {
					const offset = engine.scrollToKey(String(key));
					if (offset === null) return false;
					engine.setFocusRetention(String(key), String(key));
					scheduleScrollOffset(offset);
					bump();
					return true;
				},
				revealKey(key) {
					if (engine.snapshot().mountedKeys.includes(String(key))) return true;
					if (engine.scrollToKey(String(key)) === null) return false;
					engine.setFocusRetention(String(key), String(key));
					bump();
					return true;
				},
				settle() {
					engine.setScrollOffset(horizontal ? el.scrollLeft : el.scrollTop);
					bump();
				},
				focusKey(key) {
					return focusExactKey(String(key));
				},
				getKeys() {
					return engine.snapshot().mountedKeys;
				}
			});
		}
		const readGap = () => {
			const style = getComputedStyle(el);
			const gap = horizontal ? style.columnGap : style.rowGap;
			const value = parseFloat(gap) || 0;
			if (!gap.endsWith("%")) return value;
			const padding = horizontal ? parseFloat(style.paddingLeft) + parseFloat(style.paddingRight) : parseFloat(style.paddingTop) + parseFloat(style.paddingBottom);
			return value / 100 * ((horizontal ? el.clientWidth : el.clientHeight) - padding);
		};
		const updateViewport = () => {
			const size = horizontal ? el.clientWidth : el.clientHeight;
			if (size > 0) {
				boxMeasured = true;
				const font = getComputedStyle(el).fontSize || "16px";
				keepingPlace(() => {
					engine.setGap(readGap());
					engine.setViewport(size, `${el.clientWidth}x${el.clientHeight}@${font}`);
					const anchor = untrack(() => props.anchorKey);
					if (anchor !== undefined) engine.scrollToKey(String(anchor));
				});
				const at = engine.snapshot().scrollOffset;
				if (at !== 0 && (horizontal ? el.scrollLeft : el.scrollTop) === 0 && !kilnOwnsScrollOffset(el)) scheduleScrollOffset(at);
				bump();
				tryRestoreFocus();
			}
		};
		const onScroll = () => {
			seen = horizontal ? el.scrollLeft : el.scrollTop;
			if (kilnDefersScrollOffset(el)) return;
			engine.setScrollOffset(seen);
			bump();
		};
		const onFocusIn = (event) => {
			const target = event.target?.closest?.("[data-kiln-item-key]");
			if (target && el.contains(target)) {
				const itemKey = target.dataset.kilnItemKey ?? null;
				engine.setFocusRetention(itemKey);
				if (listId && itemKey !== null) {
					const parentItem = el.parentElement?.closest?.("[data-kiln-item-key]");
					const parentList = parentItem?.closest?.("[data-kiln-ui=\"virtual-list\"]");
					const router = getKilnActiveRouter();
					if (router && parentList?.id && parentItem?.dataset?.kilnItemKey) {
						recordDomNestedFocus(router.current.id, {
							outerListId: parentList.id,
							rowKey: parentItem.dataset.kilnItemKey,
							innerListId: listId,
							itemKey
						});
					}
				}
			}
		};
		const onFocusOut = (event) => {
			if (event.relatedTarget && !el.contains(event.relatedTarget)) {
				engine.setFocusRetention(null, null);
				bump();
			}
		};
		el.addEventListener("scroll", onScroll, { passive: true });
		el.addEventListener("focusin", onFocusIn);
		el.addEventListener("focusout", onFocusOut);
		const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(updateViewport) : null;
		ro?.observe(el);
		updateViewport();
		detachContainer = () => {
			el.removeEventListener("scroll", onScroll);
			el.removeEventListener("focusin", onFocusIn);
			el.removeEventListener("focusout", onFocusOut);
			ro?.disconnect();
		};
	};
	const slot = untrack(() => props.children);
	var _el$3 = _tmpl$3();
	_$setAttribute(_el$3, "data-kiln-scroll", horizontal ? "x" : "y");
	_$setStyleProperty(_el$3, "overflow-x", horizontal ? "auto" : "hidden");
	_$setStyleProperty(_el$3, "overflow-y", horizontal ? "hidden" : "auto");
	_$setStyleProperty(_el$3, "flex-direction", horizontal ? "row" : "column");
	_$ref(() => {
		return mount;
	}, _el$3);
	_$insert(_el$3, (() => {
		var _c$ = _$memo(() => {
			return !!filled();
		});
		return () => {
			return _c$() ? [
				(() => {
					var _el$4 = _tmpl$4();
					_$effect(() => _$readShallow(horizontal ? {
						"display": beforeSpacer() > 0 ? "block" : "none",
						"min-width": beforeSpacer() + "px",
						"flex-shrink": "0"
					} : {
						"display": beforeSpacer() > 0 ? "block" : "none",
						"min-height": beforeSpacer() + "px",
						"flex-shrink": "0"
					}), (_v$, _$p) => {
						_$style(_el$4, _v$, _$p);
					});
					return _el$4;
				})(),
				_$createComponent(SolidFor, {
					get each() {
						return keys();
					},
					children: (key) => {
						// The card's own sources: its readers run when its value changes, not when the window does.
						// A card on its way out may still be asked and keeps what it had.
						const item = createMemo((previous) => {
							const entry = byKey().get(key);
							return entry ? entry.item : previous;
						});
						const index = createMemo((previous) => byKey().get(key)?.index ?? previous ?? 0);
						const box = createMemo((previous) => {
							const entry = byKey().get(key);
							if (!entry) return previous ?? {
								type: "default",
								retained: false,
								offset: 0
							};
							return {
								type: entry.contentType,
								retained: entry.retained,
								offset: entry.retained ? entry.offset : 0
							};
						}, { equals: sameBox });
						let itemRo;
						onCleanup(() => {
							if (itemRo) {
								itemRo.disconnect();
								itemObservers.delete(itemRo);
							}
						});
						const itemStyle = () => {
							const current = box();
							const base = fixedItemSize !== undefined ? horizontal ? {
								"width": fixedItemSize + "px",
								"min-width": fixedItemSize + "px",
								"flex-shrink": "0"
							} : {
								"height": fixedItemSize + "px",
								"min-height": fixedItemSize + "px",
								"flex-shrink": "0"
							} : { "flex-shrink": "0" };
							if (!current.retained) return base;
							return horizontal ? {
								...base,
								"position": "absolute",
								"left": current.offset + "px",
								"top": "0px"
							} : {
								...base,
								"position": "absolute",
								"top": current.offset + "px",
								"left": "0px"
							};
						};
						var _el$6 = _tmpl$6();
						_el$6._$$focusin = () => engine.setFocusRetention(key);
						_$setAttribute(_el$6, "data-kiln-item-key", key);
						_$ref(() => {
							return (node) => {
								if (fixedItemSize !== undefined) return;
								itemRo = typeof ResizeObserver !== "undefined" ? new ResizeObserver(() => {
									const rect = node.getBoundingClientRect();
									const measured = horizontal ? rect.width : rect.height;
									if (engine.measure(key, measured)) {
										if (container && kilnOwnsScrollOffset(container)) {
											engine.setScrollOffset(horizontal ? container.scrollLeft : container.scrollTop);
										} else {
											pendingShift += engine.anchorShift();
										}
										bump();
									}
								}) : null;
								if (itemRo) {
									itemObservers.add(itemRo);
									itemRo.observe(node);
								}
							};
						}, _el$6);
						_$insert(_el$6, () => {
							return slot(item, index);
						});
						_$effect(() => {
							return {
								e: box().type,
								t: box().retained ? "true" : undefined,
								a: _$readShallow(itemStyle())
							};
						}, ({ e, t, a }, _p$) => {
							e !== _p$?.e && _$setAttribute(_el$6, "data-kiln-content-type", e);
							t !== _p$?.t && _$setAttribute(_el$6, "data-kiln-retained", t);
							_$style(_el$6, a, _p$?.a);
						});
						return _el$6;
					}
				}),
				(() => {
					var _el$5 = _tmpl$5();
					_$effect(() => _$readShallow(horizontal ? {
						"display": afterSpacer() > 0 ? "block" : "none",
						"min-width": afterSpacer() + "px",
						"flex-shrink": "0"
					} : {
						"display": afterSpacer() > 0 ? "block" : "none",
						"min-height": afterSpacer() + "px",
						"flex-shrink": "0"
					}), (_v$, _$p) => {
						_$style(_el$5, _v$, _$p);
					});
					return _el$5;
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
		e !== _p$?.e && _$setAttribute(_el$3, "id", e);
		_$className(_el$3, t, _p$?.t);
	});
	return _el$3;
}
export function useQuery(options) {
	const readOptions = () => ({
		queryKey: [...options.queryKey],
		queryFn: options.queryFn,
		staleTime: options.staleTime,
		gcTime: options.gcTime,
		enabled: options.enabled,
		retry: options.retry,
		retryDelay: options.retryDelay
	});
	let setState;
	const initialOpts = untrack(readOptions);
	let prevSig = JSON.stringify([initialOpts.queryKey, initialOpts.enabled ?? true]);
	let sub = untrack(() => createKilnQuerySubscription(initialOpts, (next) => setState?.(next)));
	const [state, set] = createSignal(sub.initial);
	setState = set;
	createEffect(readOptions, (next) => {
		const nextSig = JSON.stringify([next.queryKey, next.enabled ?? true]);
		if (nextSig === prevSig) return;
		prevSig = nextSig;
		untrack(() => {
			sub.unsubscribe();
			sub = createKilnQuerySubscription(next, (val) => set(val));
			set(sub.initial);
		});
	});
	onCleanup(() => sub.unsubscribe());
	return state;
}
export function useInfiniteQuery(options) {
	const readOptions = () => ({
		queryKey: [...options.queryKey],
		initialPageParam: options.initialPageParam,
		queryFn: options.queryFn,
		getNextPageParam: options.getNextPageParam,
		staleTime: options.staleTime,
		gcTime: options.gcTime,
		enabled: options.enabled,
		retry: options.retry,
		retryDelay: options.retryDelay
	});
	let setState;
	const initialOpts = untrack(readOptions);
	let prevSig = JSON.stringify([initialOpts.queryKey, initialOpts.enabled ?? true]);
	let sub = untrack(() => createKilnInfiniteQuerySubscription(initialOpts, (next) => setState?.(next)));
	const [state, set] = createSignal(sub.initial);
	setState = set;
	createEffect(readOptions, (next) => {
		const nextSig = JSON.stringify([next.queryKey, next.enabled ?? true]);
		if (nextSig === prevSig) return;
		prevSig = nextSig;
		untrack(() => {
			sub.unsubscribe();
			sub = createKilnInfiniteQuerySubscription(next, (val) => set(val));
			set(sub.initial);
		});
	});
	onCleanup(() => sub.unsubscribe());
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
	const dispose = router ? router.useBackHandler(handler, depth) : registerKilnBackHandler(handler, depth);
	if (typeof dispose === "function") onCleanup(dispose);
}
// A page reads its own entry, which never changes; what is outside a page follows the current one.
function routeValue(read) {
	const page = usePageContext(KilnPage);
	if (page) {
		const value = read(page);
		return () => value;
	}
	const router = getKilnActiveRouter();
	const [value, setValue] = createSignal(read(router?.current));
	if (router) onCleanup(router.subscribe((entry) => setValue(read(entry))));
	return value;
}
export function useRouteParams() {
	return routeValue((entry) => entry?.destination.params ?? {});
}
// `fields` are those of the type of the call, written by the build: name, kind, whether it is required.
export function useSearch(fields = []) {
	return routeValue((entry) => {
		const given = entry?.destination.search ?? {};
		const search = Object.create(null);
		for (const [name, kind, required] of fields) {
			if (Object.hasOwn(given, name) && typeof given[name] === kind) search[name] = given[name];
			else if (required) search[name] = kind === "string" ? "" : kind === "number" ? 0 : false;
		}
		return search;
	});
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
// Остаётся только в мёртвом коде: живые вызовы заменены постоянной до печати.
export function usePlatform() {
	return "web";
}
// Значение `setTvMode` — одно на приложение и между запусками не хранится.
const [tvOverride, setTvOverride] = createSignal(null, { ownedWrite: true });
export function setTvMode(value) {
	setTvOverride(value ?? null);
}
export function useTvMode() {
	return () => tvOverride() ?? false;
}
// Те же правила, что у `@media (min-width: …)`: 599.5px — ещё `compact`.
export function useWindowClass() {
	const medium = window.matchMedia("(min-width: 600px)");
	const expanded = window.matchMedia("(min-width: 840px)");
	const read = () => expanded.matches ? "expanded" : medium.matches ? "medium" : "compact";
	const [windowClass, setWindowClass] = createSignal(read(), { ownedWrite: true });
	const update = () => setWindowClass(read());
	medium.addEventListener("change", update);
	expanded.addEventListener("change", update);
	onCleanup(() => {
		medium.removeEventListener("change", update);
		expanded.removeEventListener("change", update);
	});
	return windowClass;
}
export function logFrame(tag, message) {
	const emit = () => console.info(`[${tag}] ${message}`);
	if (typeof requestAnimationFrame === "function") requestAnimationFrame(emit);
	else emit();
}
_$delegateEvents(["focusin"]);
