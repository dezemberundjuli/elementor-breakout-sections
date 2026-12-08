/**
 * Elementor Breakout Sections
 *
 * Restores full-width breakout behaviour for Elementor Container layouts.
 * Add the class "breakout-section" to an outer Elementor container.
 */

(function () {
	'use strict';

	const styleProperties = [
		'position',
		'width',
		'max-width',
		'left',
		'margin-left',
		'margin-right',
		'box-sizing',
		'z-index',
	];

	let scheduled = false;
	let observerStarted = false;
	let editorFallbackStarted = false;
	let fontObserverStarted = false;
	let resizeObserver = null;
	const observedElements = new Set();

	const originalInlineStyles = new WeakMap();
	const processedElements = new Set();

	function getViewportWidth() {
		return document.documentElement.clientWidth || window.innerWidth;
	}

	function rememberOriginalInlineStyles(element) {
		if (originalInlineStyles.has(element)) {
			return;
		}

		const original = {};

		styleProperties.forEach((property) => {
			original[property] = {
				value: element.style.getPropertyValue(property),
				priority: element.style.getPropertyPriority(property),
			};
		});

		originalInlineStyles.set(element, original);
	}

	function restoreOriginalInlineStyles(element) {
		const original = originalInlineStyles.get(element);

		if (!original) {
			return;
		}

		styleProperties.forEach((property) => {
			if (original[property].value) {
				element.style.setProperty(property, original[property].value, original[property].priority);
			} else {
				element.style.removeProperty(property);
			}
		});

		element.classList.remove('breakout-ready');
		originalInlineStyles.delete(element);
		processedElements.delete(element);
	}

	// Only write changed values to avoid unnecessary style invalidations.
	function setStyle(element, property, value, priority = '') {
		if (element.style.getPropertyValue(property) !== value ||
			element.style.getPropertyPriority(property) !== priority) {
			element.style.setProperty(property, value, priority);
		}
	}

	function stretchBreakout(element) {
		if (!element.classList.contains('breakout-section')) {
			return;
		}

		rememberOriginalInlineStyles(element);
		processedElements.add(element);

		const viewportWidth = getViewportWidth();
		if (!viewportWidth || !element.getClientRects().length) {
			return;
		}

		setStyle(element, 'position', 'relative');
		setStyle(element, 'width', viewportWidth + 'px', 'important');
		setStyle(element, 'max-width', viewportWidth + 'px', 'important');
		setStyle(element, 'margin-left', '0px');
		setStyle(element, 'margin-right', '0px');
		setStyle(element, 'box-sizing', 'border-box');
		setStyle(element, 'z-index', '1');

		/**
		 * Important:
		 * Do not reset left to 0 on every run.
		 *
		 * The Elementor editor fallback may run repeatedly. Resetting left first
		 * would cause visible flickering. Instead, calculate the natural offset
		 * based on the current rendered position and current left value.
		 */
		const rect = element.getBoundingClientRect();
		const currentLeft = parseFloat(window.getComputedStyle(element).left) || 0;
		// rect.left is viewport-relative, but the target is the document's
		// left edge. Including scrollX prevents an existing horizontal scroll
		// offset from becoming part of the breakout's width/position error.
		const documentLeft = rect.left + window.scrollX;
		const targetLeft = currentLeft - documentLeft;

		if (Math.abs(currentLeft - targetLeft) > 0.5) {
			setStyle(element, 'left', targetLeft + 'px');
		}

		// Adding an existing class still emits a class mutation in browsers.
		// Guard it to prevent the MutationObserver from scheduling itself.
		if (!element.classList.contains('breakout-ready')) {
			element.classList.add('breakout-ready');
		}
	}

	function cleanupRemovedBreakouts() {
		processedElements.forEach((element) => {
			if (!document.documentElement.contains(element)) {
				restoreOriginalInlineStyles(element);
				return;
			}

			if (!element.classList.contains('breakout-section')) {
				restoreOriginalInlineStyles(element);
			}
		});
	}

	// Observe layout containers, not the individual slideshow images. The
	// browser can change their dimensions after load without a window resize.
	function syncResizeObserver(breakouts) {
		if (typeof window.ResizeObserver !== 'function') {
			return;
		}

		if (!resizeObserver) {
			resizeObserver = new ResizeObserver(scheduleStretchBreakouts);
		}

		const next = new Set();
		breakouts.forEach((element) => {
			for (let node = element; node; node = node.parentElement) {
				next.add(node);
			}
		});

		observedElements.forEach((element) => {
			if (!next.has(element)) {
				resizeObserver.unobserve(element);
				observedElements.delete(element);
			}
		});

		next.forEach((element) => {
			if (!observedElements.has(element)) {
				resizeObserver.observe(element);
				observedElements.add(element);
			}
		});
	}

	function stretchBreakouts() {
		cleanupRemovedBreakouts();

		const breakouts = document.querySelectorAll('.breakout-section');

		syncResizeObserver(breakouts);
		breakouts.forEach(stretchBreakout);
	}

	function scheduleStretchBreakouts() {
		if (scheduled) {
			return;
		}

		scheduled = true;

		window.requestAnimationFrame(() => {
			scheduled = false;
			stretchBreakouts();
		});
	}

	function observeBreakoutChanges() {
		if (observerStarted || !document.body) {
			return;
		}

		observerStarted = true;

		const observer = new MutationObserver((mutations) => {
			for (const mutation of mutations) {
				if (mutation.type === 'childList') {
					scheduleStretchBreakouts();
					return;
				}

				if (
					mutation.type === 'attributes' &&
					mutation.attributeName === 'class' &&
					mutation.target instanceof Element
				) {
					if (
						mutation.target.classList.contains('breakout-section') ||
						processedElements.has(mutation.target) ||
						mutation.target.closest('.breakout-section') ||
						observedElements.has(mutation.target)
					) {
						scheduleStretchBreakouts();
						return;
					}
				}
			}
		});

		observer.observe(document.body, {
			childList: true,
			subtree: true,
			attributes: true,
			attributeFilter: ['class'],
		});
	}

	function isElementorEditMode() {
		if (
			window.elementorFrontend &&
			typeof window.elementorFrontend.isEditMode === 'function' &&
			window.elementorFrontend.isEditMode()
		) {
			return true;
		}

		if (
			document.body &&
			document.body.classList.contains('elementor-editor-active')
		) {
			return true;
		}

		return false;
	}

	function startEditorFallback() {
		if (editorFallbackStarted || !isElementorEditMode()) {
			return;
		}

		editorFallbackStarted = true;

		/**
		 * Elementor editor fallback.
		 *
		 * Elementor does not always expose live CSS-class changes as predictable
		 * DOM mutations inside the preview iframe. While editing, recalculate
		 * periodically so newly added or removed breakout sections update without
		 * a page reload.
		 */
		window.setInterval(scheduleStretchBreakouts, 500);
	}

	function initBreakouts() {
		observeBreakoutChanges();
		scheduleStretchBreakouts();
		startEditorFallback();
		if (!fontObserverStarted && document.fonts && document.fonts.ready) {
			fontObserverStarted = true;
			document.fonts.ready.then(scheduleStretchBreakouts);
		}
	}

	window.addEventListener('load', initBreakouts);
	window.addEventListener('pageshow', initBreakouts);
	window.addEventListener('resize', scheduleStretchBreakouts);

	document.addEventListener('DOMContentLoaded', initBreakouts);

	window.addEventListener('elementor/frontend/init', () => {
		initBreakouts();
		window.requestAnimationFrame(startEditorFallback);
	});

	if (document.readyState !== 'loading') {
		initBreakouts();

		window.setTimeout(startEditorFallback, 500);
		window.setTimeout(startEditorFallback, 1500);
	}
})();
