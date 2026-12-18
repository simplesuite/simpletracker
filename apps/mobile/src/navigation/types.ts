/** Navigation param lists shared across the mobile app. */

import type { NavigatorScreenParams } from '@react-navigation/native';

export type NotesStackParamList = {
    NotesList: undefined;
};

export type TasksStackParamList = {
    TasksList: undefined;
};

export type ProjectsStackParamList = {
    ProjectsList: undefined;
};

export type SettingsStackParamList = {
    SettingsHome: undefined;
};

export type AuthStackParamList = {
    SignIn: undefined;
    SignUp: undefined;
    ForgotPassword: undefined;
    ResetPassword: undefined;
};

export type RootTabParamList = {
    Notes: NavigatorScreenParams<NotesStackParamList>;
    Tasks: NavigatorScreenParams<TasksStackParamList>;
    Projects: NavigatorScreenParams<ProjectsStackParamList>;
    Settings: NavigatorScreenParams<SettingsStackParamList>;
};

/**
 * Detail screens live in one root stack above the tabs. Whichever tab, screen
 * or notification opens a task, note or project, it is pushed on top of the
 * current screen, so Back returns to where the user came from.
 */
export type RootStackParamList = {
    Tabs: NavigatorScreenParams<RootTabParamList>;
    TaskDetail: { id: string };
    NoteDetail: { id: string };
    ProjectDetail: { id: string };
};
