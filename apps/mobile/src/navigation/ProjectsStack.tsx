import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { ProjectsListScreen } from '../screens/ProjectsListScreen';
import { useStackScreenOptions } from './stackScreenOptions';
import type { ProjectsStackParamList } from './types';

const Stack = createNativeStackNavigator<ProjectsStackParamList>();

export function ProjectsStack() {
    const screenOptions = useStackScreenOptions();

    return (
        <Stack.Navigator screenOptions={screenOptions}>
            <Stack.Screen
                name="ProjectsList"
                component={ProjectsListScreen}
                options={{ title: 'Projects' }}
            />
        </Stack.Navigator>
    );
}
