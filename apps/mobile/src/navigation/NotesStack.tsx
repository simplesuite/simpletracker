import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { NotesListScreen } from '../screens/NotesListScreen';
import { useStackScreenOptions } from './stackScreenOptions';
import type { NotesStackParamList } from './types';

const Stack = createNativeStackNavigator<NotesStackParamList>();

export function NotesStack() {
    const screenOptions = useStackScreenOptions();

    return (
        <Stack.Navigator screenOptions={screenOptions}>
            <Stack.Screen
                name="NotesList"
                component={NotesListScreen}
                options={{ title: 'Notes' }}
            />
        </Stack.Navigator>
    );
}
