import { useRef, useState } from 'react';
import { Animated, PanResponder, View } from 'react-native';
import type { ReactNode } from 'react';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { getShiftOffset, getTargetIndex } from '../lib/checklistReorder';
import type { RowLayout } from '../lib/checklistReorder';

/**
 * Drag-to-reorder state for a vertical list. Uses only react-native's PanResponder and Animated.
 * Gestures report `dy` relative to where they started, so scroll offset and screen coordinates never mix in.
 * Row layouts must come from `onLayout` of rows sharing one parent.
 */
export function useChecklistDrag(ids: string[], onReorder: (id: string, targetIndex: number) => void) {
    const layouts = useRef<Record<string, RowLayout | undefined>>({});
    const latest = useRef({ ids, onReorder });
    latest.current = { ids, onReorder };
    const dragY = useRef(new Animated.Value(0)).current;
    const targetRef = useRef(-1);
    const [draggedId, setDraggedId] = useState<string | null>(null);
    const [targetIndex, setTargetIndex] = useState(-1);

    const reset = () => {
        dragY.setValue(0);
        targetRef.current = -1;
        setDraggedId(null);
        setTargetIndex(-1);
    };

    const start = (id: string) => {
        const from = latest.current.ids.indexOf(id);
        if (from < 0 || !layouts.current[id]) return;
        targetRef.current = from;
        dragY.setValue(0);
        setDraggedId(id);
        setTargetIndex(from);
    };
    const move = (id: string, dy: number) => {
        if (targetRef.current < 0) return;
        dragY.setValue(dy);
        const target = getTargetIndex(latest.current.ids, layouts.current, id, dy);
        if (target !== targetRef.current) {
            targetRef.current = target;
            setTargetIndex(target);
        }
    };
    const end = (id: string, dy: number) => {
        if (targetRef.current < 0) return;
        const { ids: currentIds, onReorder: reorder } = latest.current;
        const target = getTargetIndex(currentIds, layouts.current, id, dy);
        reset();
        if (target >= 0 && target !== currentIds.indexOf(id)) reorder(id, target);
    };

    const from = draggedId ? ids.indexOf(draggedId) : -1;
    const draggedHeight = draggedId ? layouts.current[draggedId]?.height ?? 0 : 0;

    return {
        /** Disable the parent ScrollView while true. */
        dragging: draggedId !== null,
        onRowLayout: (id: string, layout: RowLayout) => { layouts.current[id] = layout; },
        handleCallbacks: (id: string) => ({ onStart: () => start(id), onMove: (dy: number) => move(id, dy), onEnd: (dy: number) => end(id, dy), onCancel: reset }),
        rowStyle: (id: string, index: number) => {
            if (id === draggedId) return { zIndex: 10, elevation: 6, opacity: 0.9, transform: [{ translateY: dragY }, { scale: 1.02 }] };
            return { transform: [{ translateY: draggedId ? getShiftOffset(index, from, targetIndex, draggedHeight) : 0 }] };
        },
    };
}

interface HandleProps {
    label: string;
    color: string;
    onStart: () => void;
    onMove: (dy: number) => void;
    onEnd: (dy: number) => void;
    onCancel: () => void;
}

/** Grip icon that starts a drag immediately on touch and refuses to hand the gesture to the ScrollView. */
export function ChecklistDragHandle(props: HandleProps): ReactNode {
    const propsRef = useRef(props);
    propsRef.current = props;
    const responder = useRef(PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: () => propsRef.current.onStart(),
        onPanResponderMove: (_event, gesture) => propsRef.current.onMove(gesture.dy),
        onPanResponderRelease: (_event, gesture) => propsRef.current.onEnd(gesture.dy),
        onPanResponderTerminate: () => propsRef.current.onCancel(),
    })).current;

    return (
        <View {...responder.panHandlers} accessible accessibilityRole="button" accessibilityLabel={props.label} accessibilityHint="Drag to reorder" className="h-10 w-10 items-center justify-center rounded-xl">
            <MaterialCommunityIcons name="drag-horizontal" size={21} color={props.color} />
        </View>
    );
}
