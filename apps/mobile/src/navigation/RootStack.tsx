import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { MainTabs } from './MainTabs';
import { useStackScreenOptions } from './stackScreenOptions';
import { TaskDetailScreen } from '../screens/TaskDetailScreen';
import { NoteDetailScreen } from '../screens/NoteDetailScreen';
import { ProjectDetailScreen } from '../screens/ProjectDetailScreen';
import type { RootStackParamList } from './types';

const Stack = createNativeStackNavigator<RootStackParamList>();

export function RootStack() {
    const screenOptions = useStackScreenOptions();

    return (
        <Stack.Navigator screenOptions={screenOptions}>
            <Stack.Screen name="Tabs" component={MainTabs} options={{ headerShown: false }} />
            <Stack.Screen name="TaskDetail" component={TaskDetailScreen} options={{ title: 'Task' }} />
            <Stack.Screen name="NoteDetail" component={NoteDetailScreen} options={{ title: 'Note' }} />
            <Stack.Screen name="ProjectDetail" component={ProjectDetailScreen} options={{ title: 'Project' }} />
        </Stack.Navigator>
    );
}
