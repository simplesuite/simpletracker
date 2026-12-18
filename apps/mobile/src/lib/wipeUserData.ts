import AsyncStorage from '@react-native-async-storage/async-storage';
import { clearLocalData } from '@simpletracker/core';
import { cancelLocalTaskNotifications } from './notifications';
import { adoptUser as adopt, wipeUserData as wipe, type WipeDeps } from './userDataWipe';

const deps: WipeDeps = {
    clearLocalData,
    cancelNotifications: cancelLocalTaskNotifications,
    storage: AsyncStorage,
};

/** The one place that wipes account data: sign-out, session end and user change all call this. */
export const wipeUserData = () => wipe(deps);
export const adoptUser = (userId: string) => adopt(userId, deps);
