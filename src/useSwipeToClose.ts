import { useCallback, useRef, useEffect } from 'react';
import type { UseSwipeToCloseOptions, UseSwipeToCloseReturn } from './types';

const OPEN_EASING = 'cubic-bezier(0.32, 0.72, 0, 1)';
const CLOSE_EASING = 'cubic-bezier(0.4, 0.0, 0.2, 1)';
const SPRING_EASING = 'cubic-bezier(0.175, 0.885, 0.32, 1.275)';

const getTranslateY = (element: HTMLElement): number => {
    const style = window.getComputedStyle(element);
    const transform = style.transform;
    if (transform === 'none' || !transform) return 0;
    try {
        const matrix = new DOMMatrixReadOnly(transform);
        return matrix.m42;
    } catch (e) {
        const match = transform.match(/matrix\(([^)]+)\)/);
        if (match) {
            const values = match[1].split(',').map(Number);
            return values[5] || 0;
        }
        return 0;
    }
};

export function useSwipeToClose({
    isOpen,
    onClose,
    threshold = 0.25,
    isEnabled = true,
    contentSelector,
}: UseSwipeToCloseOptions): UseSwipeToCloseReturn {
    const sheetRef = useRef<HTMLDivElement>(null);
    const contentRef = useRef<HTMLDivElement>(null);
    const onCloseRef = useRef(onClose);
    onCloseRef.current = onClose;

    const dragStartY = useRef(0);
    const dragStartTime = useRef(0);
    const gestureIntent = useRef<'none' | 'sheet' | 'content'>('none');
    const initialSheetY = useRef(0);
    const startScrollTop = useRef(0);
    const isControllingScroll = useRef(false);
    const activeTouchId = useRef<number | null>(null);

    const rafIdRef = useRef<number | null>(null);
    const pendingTranslateYRef = useRef<number>(0);
    const isRafScheduledRef = useRef(false);

    const isMobileNow = useCallback(() => {
        if (typeof window === 'undefined') return false;
        const hasTouch =
            window.matchMedia('(pointer: coarse)').matches ||
            'ontouchstart' in window ||
            navigator.maxTouchPoints > 0;
        const isSmallScreen = window.matchMedia('(max-width: 1024px)').matches;
        return hasTouch && isSmallScreen;
    }, []);

    const getContentElement = useCallback(() => {
        if (contentSelector && sheetRef.current) {
            return sheetRef.current.querySelector(contentSelector);
        }
        return contentRef.current;
    }, [contentSelector]);

    const cancelPendingRaf = useCallback(() => {
        if (rafIdRef.current !== null) {
            cancelAnimationFrame(rafIdRef.current);
            rafIdRef.current = null;
        }
        isRafScheduledRef.current = false;
    }, []);

    const applyPendingTransform = useCallback(() => {
        const sheet = sheetRef.current;
        if (sheet) {
            sheet.style.transform = `translateY(${pendingTranslateYRef.current}px)`;
        }
        rafIdRef.current = null;
        isRafScheduledRef.current = false;
    }, []);

    const scheduleSheetTransformUpdate = useCallback(
        (translateY: number) => {
            pendingTranslateYRef.current = translateY;

            if (!isRafScheduledRef.current) {
                isRafScheduledRef.current = true;
                rafIdRef.current = requestAnimationFrame(applyPendingTransform);
            }
        },
        [applyPendingTransform]
    );

    const animateOpen = useCallback(() => {
        const sheet = sheetRef.current;
        if (!sheet) return;

        sheet.style.transition = 'none';
        sheet.style.transform = '';
        initialSheetY.current = 0;

        const isMobile = isEnabled ? isMobileNow() : false;
        const keyframes: Keyframe[] = isMobile
            ? [{ transform: 'translateY(100%)' }, { transform: 'translateY(0)' }]
            : [{ transform: 'translateY(48px) scale(0.98)' }, { transform: 'translateY(0) scale(1)' }];

        const anim = sheet.animate(keyframes, { duration: 400, easing: OPEN_EASING, fill: 'forwards' });
        anim.onfinish = () => {
            sheet.style.transform = '';
            initialSheetY.current = 0;
        };
    }, [isEnabled, isMobileNow]);

    const animateToOpen = useCallback(
        (startDelta?: number) => {
            const sheet = sheetRef.current;
            if (!sheet) return;

            const actualStartDelta = startDelta !== undefined ? startDelta : initialSheetY.current;
            const isMobile = isEnabled ? isMobileNow() : false;

            const keyframes: Keyframe[] = isMobile
                ? [{ transform: `translateY(${actualStartDelta}px)` }, { transform: 'translateY(0)' }]
                : [{ transform: `translateY(${actualStartDelta}px) scale(1)` }, { transform: 'translateY(0) scale(1)' }];

            const anim = sheet.animate(keyframes, { duration: 300, easing: OPEN_EASING, fill: 'forwards' });
            anim.onfinish = () => {
                sheet.style.transform = '';
                initialSheetY.current = 0;
            };
        },
        [isEnabled, isMobileNow]
    );

    const animateClose = useCallback(
        (startDelta?: number) => {
            const sheet = sheetRef.current;
            if (!sheet) {
                onCloseRef.current();
                return;
            }

            const actualStartDelta = startDelta !== undefined ? startDelta : initialSheetY.current;
            const isMobile = isEnabled ? isMobileNow() : false;

            const keyframes: Keyframe[] = isMobile
                ? [{ transform: `translateY(${actualStartDelta}px)` }, { transform: 'translateY(100%)' }]
                : [{ transform: `translateY(${actualStartDelta}px) scale(1)` }, { transform: 'translateY(100%) scale(0.9)' }];

            const anim = sheet.animate(keyframes, { duration: 250, easing: CLOSE_EASING, fill: 'forwards' });
            anim.onfinish = () => {
                onCloseRef.current();
            };
        },
        [isEnabled, isMobileNow]
    );

    const animateSnapBack = useCallback((startDelta?: number) => {
        const sheet = sheetRef.current;
        if (!sheet) return;

        const actualStartDelta = startDelta !== undefined ? startDelta : initialSheetY.current;

        const anim = sheet.animate(
            [{ transform: `translateY(${actualStartDelta}px)` }, { transform: 'translateY(0)' }],
            { duration: 400, easing: SPRING_EASING, fill: 'forwards' }
        );
        anim.onfinish = () => {
            sheet.style.transform = '';
            initialSheetY.current = 0;
        };
    }, []);

    useEffect(() => {
        if (!isEnabled || !isOpen) return;
        const sheet = sheetRef.current;
        const content = getContentElement();
        if (!sheet || !content) return;

        const onTouchStart = (e: TouchEvent) => {
            if (!isMobileNow()) return;
            if (activeTouchId.current !== null) return;

            const touch = e.touches[0];
            activeTouchId.current = touch.identifier;

            gestureIntent.current = 'none';
            dragStartY.current = touch.clientY;
            dragStartTime.current = Date.now();
            startScrollTop.current = content.scrollTop;
            isControllingScroll.current = false;

            cancelPendingRaf();

            const animations = sheet.getAnimations();
            let currentY = 0;

            if (animations.length > 0) {
                sheet.getBoundingClientRect();
                currentY = getTranslateY(sheet);
                animations.forEach((anim) => anim.cancel());
            } else {
                const currentTransform = sheet.style.transform;
                const match = currentTransform ? currentTransform.match(/translateY\(([-\d.]+)px\)/) : null;
                currentY = match ? parseFloat(match[1]) : 0;
            }

            initialSheetY.current = currentY;
            sheet.style.transform = `translateY(${currentY}px)`;
        };

        const onTouchMove = (e: TouchEvent) => {
            if (!isMobileNow()) return;
            if (activeTouchId.current === null) return;

            const touch = Array.from(e.touches).find((t) => t.identifier === activeTouchId.current);
            if (!touch) return;

            const currentY = touch.clientY;
            const deltaY = currentY - dragStartY.current;

            if (gestureIntent.current === 'none') {
                if (Math.abs(deltaY) > 5) {
                    if (deltaY > 0) {
                        if (startScrollTop.current > 0) {
                            gestureIntent.current = 'content';
                        } else {
                            gestureIntent.current = 'sheet';
                        }
                    } else {
                        if (initialSheetY.current === 0) {
                            gestureIntent.current = 'content';
                        } else {
                            gestureIntent.current = 'sheet';
                        }
                    }
                }
            }

            if (gestureIntent.current === 'sheet') {
                e.preventDefault();
                const targetY = initialSheetY.current + deltaY;

                if (targetY <= 0) {
                    scheduleSheetTransformUpdate(0);
                    gestureIntent.current = 'content';
                    isControllingScroll.current = false;

                    dragStartY.current = currentY;
                    dragStartTime.current = Date.now();
                    initialSheetY.current = 0;
                    startScrollTop.current = content.scrollTop;
                } else {
                    scheduleSheetTransformUpdate(targetY);
                }
            } else if (gestureIntent.current === 'content') {
                const currentScrollTop = content.scrollTop;

                if (deltaY > 0 && currentScrollTop === 0) {
                    if (!isControllingScroll.current) {
                        isControllingScroll.current = true;
                        dragStartY.current = currentY;
                        startScrollTop.current = 0;
                    }

                    e.preventDefault();
                    const sheetDeltaY = currentY - dragStartY.current;
                    scheduleSheetTransformUpdate(sheetDeltaY);
                } else if (isControllingScroll.current && deltaY < 0) {
                    e.preventDefault();
                    const sheetDeltaY = currentY - dragStartY.current;
                    if (sheetDeltaY <= 0) {
                        scheduleSheetTransformUpdate(0);
                        isControllingScroll.current = false;
                        dragStartY.current = currentY;
                        startScrollTop.current = content.scrollTop;
                    } else {
                        scheduleSheetTransformUpdate(sheetDeltaY);
                    }
                }
            }
        };

        const onTouchEnd = (e: TouchEvent) => {
            if (!isMobileNow()) return;
            if (activeTouchId.current === null) return;

            const touch = Array.from(e.changedTouches).find((t) => t.identifier === activeTouchId.current);
            if (!touch) return;

            activeTouchId.current = null;

            cancelPendingRaf();

            if (gestureIntent.current === 'sheet') {
                const currentY = touch.clientY;
                const deltaY = currentY - dragStartY.current;
                const deltaTime = Date.now() - dragStartTime.current;
                const velocity = deltaY / deltaTime;

                const closeThreshold = sheet.offsetHeight * threshold;
                const isFastSwipe = velocity > 0.5;

                const finalTranslateY = initialSheetY.current + deltaY;

                if (deltaY < -closeThreshold || velocity < -0.5) {
                    animateToOpen(finalTranslateY);
                } else if (finalTranslateY > closeThreshold || isFastSwipe) {
                    animateClose(finalTranslateY);
                } else {
                    animateSnapBack(finalTranslateY);
                }
            } else if (isControllingScroll.current) {
                const currentY = touch.clientY;
                const sheetDeltaY = currentY - dragStartY.current;

                if (sheetDeltaY > 0) {
                    animateClose(sheetDeltaY);
                } else {
                    sheet.style.transform = 'translateY(0)';
                }
            }

            gestureIntent.current = 'none';
            isControllingScroll.current = false;
        };

        sheet.addEventListener('touchstart', onTouchStart, { passive: true });
        sheet.addEventListener('touchmove', onTouchMove, { passive: false });
        sheet.addEventListener('touchend', onTouchEnd, { passive: true });

        return () => {
            sheet.removeEventListener('touchstart', onTouchStart);
            sheet.removeEventListener('touchmove', onTouchMove);
            sheet.removeEventListener('touchend', onTouchEnd);
            cancelPendingRaf();
        };
    }, [
        isOpen,
        isEnabled,
        isMobileNow,
        threshold,
        animateClose,
        animateSnapBack,
        animateToOpen,
        getContentElement,
        cancelPendingRaf,
        scheduleSheetTransformUpdate,
    ]);
    useEffect(() => {
        return () => {
            cancelPendingRaf();
            sheetRef.current?.getAnimations().forEach((anim) => anim.cancel());
        };
    }, [cancelPendingRaf]);

    return { sheetRef, contentRef, animateOpen, animateClose };
}