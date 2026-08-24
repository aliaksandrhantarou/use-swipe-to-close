export interface UseSwipeToCloseOptions {
    isOpen: boolean;
    onClose: () => void;
    threshold?: number;
    isEnabled?: boolean;
    contentSelector?: string;
}
export interface UseSwipeToCloseReturn {
    sheetRef: React.RefObject<HTMLDivElement>;
    contentRef: React.RefObject<HTMLDivElement>;
    animateOpen: () => void;
    animateClose: (startDelta?: number) => void;
}
