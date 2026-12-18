import { StackActions } from '@react-navigation/native';
import type { NavigationProp, ParamListBase } from '@react-navigation/native';
import type { RootStackParamList } from './types';

type DetailRoute = Exclude<keyof RootStackParamList, 'Tabs'>;

/**
 * Pushes a task, note or project detail screen on the root stack from any
 * screen. The action bubbles up to the root stack, which always adds a new
 * screen, so Back returns to the screen that opened it, even when the same
 * kind of detail screen is already open.
 */
export function openDetail(
    navigation: Pick<NavigationProp<ParamListBase>, 'dispatch'>,
    name: DetailRoute,
    id: string,
) {
    navigation.dispatch(StackActions.push(name, { id }));
}
