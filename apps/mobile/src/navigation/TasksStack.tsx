import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { TasksListScreen } from '../screens/TasksListScreen';
import { useStackScreenOptions } from './stackScreenOptions';
import type { TasksStackParamList } from './types';

const Stack = createNativeStackNavigator<TasksStackParamList>();

export function TasksStack() {
    const screenOptions = useStackScreenOptions();

    return (
        <Stack.Navigator screenOptions={screenOptions}>
            <Stack.Screen
                name="TasksList"
                component={TasksListScreen}
                options={{ title: 'Tasks' }}
            />
        </Stack.Navigator>
    );
}
