import type { NativeStackNavigationOptions } from '@react-navigation/native-stack';
import { getUiTheme } from '@simpletracker/ui';
import { useThemeStore } from '../store/themeStore';

/** Header and background styling shared by every native stack in the app. */
export function useStackScreenOptions(): NativeStackNavigationOptions {
    const { effectiveTheme } = useThemeStore();
    const theme = getUiTheme(effectiveTheme);
    return {
        contentStyle: { backgroundColor: theme.background },
        headerStyle: { backgroundColor: theme.surface },
        headerTintColor: theme.onSurface,
        headerTitleStyle: { color: theme.onSurface, fontWeight: '700' },
        headerShadowVisible: false,
    };
}
