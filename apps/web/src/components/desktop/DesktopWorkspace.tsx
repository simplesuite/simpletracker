import type { ReactNode } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import Box from '@mui/material/Box';
import List from '@mui/material/List';
import ListItem from '@mui/material/ListItem';
import ListItemButton from '@mui/material/ListItemButton';
import ListItemIcon from '@mui/material/ListItemIcon';
import Typography from '@mui/material/Typography';
import DescriptionOutlinedIcon from '@mui/icons-material/DescriptionOutlined';
import TaskAltIcon from '@mui/icons-material/TaskAlt';
import FolderOutlinedIcon from '@mui/icons-material/FolderOutlined';
import SettingsOutlinedIcon from '@mui/icons-material/SettingsOutlined';
import AppToolbar from '../subcomponents/AppToolbar';
import UserAvatar from '../subcomponents/UserAvatar';
import { desktopToolbarOffset } from '../../lib/useDesktopLayout';
import { useGlobalStore } from '../../store/globalStore';

const sections = [
    { path: '/notes', title: 'Notes', Icon: DescriptionOutlinedIcon },
    { path: '/tasks', title: 'Tasks', Icon: TaskAltIcon },
    { path: '/projects', title: 'Projects', Icon: FolderOutlinedIcon },
    { path: '/settings', title: 'Settings', Icon: SettingsOutlinedIcon },
];

export default function DesktopWorkspace({ children }: { children: ReactNode }) {
    const { pathname } = useLocation();
    const user = useGlobalStore(s => s.currentUser);
    const name = user.fullName?.trim();

    return (
        <Box sx={{ minHeight: '100dvh', bgcolor: 'background.default' }}>
            <AppToolbar desktop />
            <Box sx={{
                display: 'grid', gridTemplateColumns: { xs: '176px minmax(0, 1fr)', lg: '208px minmax(0, 1fr)' },
                minHeight: `calc(100dvh - ${desktopToolbarOffset})`, maxWidth: 1920, mx: 'auto',
            }}>
                <Box component="aside" sx={{ bgcolor: 'background.paper', borderRight: 1, borderColor: 'divider', minWidth: 0 }}>
                    <Box sx={{
                        position: 'sticky', top: desktopToolbarOffset, height: `calc(100dvh - ${desktopToolbarOffset})`,
                        overflowY: 'auto', px: 1.25, py: 2, display: 'flex', flexDirection: 'column',
                    }}>
                        <Box component="nav" aria-label="Desktop navigation">
                            <List disablePadding>
                                {sections.map(({ path, title, Icon }) => {
                                    const active = pathname === path || pathname.startsWith(path + '/');
                                    return (
                                        <ListItem key={path} disablePadding sx={{ mb: 0.5 }}>
                                            <ListItemButton component={NavLink} to={path} selected={active}
                                                sx={theme => ({
                                                    minHeight: 46, px: 1.5, borderRadius: '10px',
                                                    color: active ? (theme.palette.mode === 'dark' ? '#ffdf86' : '#765400') : 'text.primary',
                                                    '&.Mui-focusVisible': {
                                                        outline: '2px solid', outlineColor: 'primary.main', outlineOffset: -2,
                                                    },
                                                })}>
                                                <ListItemIcon sx={{ minWidth: 34, color: 'inherit' }}>
                                                    <Icon fontSize="small" />
                                                </ListItemIcon>
                                                <Typography variant="body2" sx={{ fontWeight: active ? 700 : 500 }}>{title}</Typography>
                                            </ListItemButton>
                                        </ListItem>
                                    );
                                })}
                            </List>
                        </Box>
                        {(user.recordID || name) && (
                            <Box sx={{
                                display: 'flex', alignItems: 'center', gap: 1.25, mt: 'auto',
                                px: 1.5, pt: 1.5, borderTop: 1, borderColor: 'divider',
                            }}>
                                <UserAvatar user={user} sx={{ width: 32, height: 32, fontSize: 12, flexShrink: 0 }} />
                                <Typography variant="body2" sx={{ fontWeight: 600 }} noWrap title={name}>{name || 'User'}</Typography>
                            </Box>
                        )}
                    </Box>
                </Box>
                <Box component="main" sx={{
                    width: '100%', maxWidth: 1560, mx: 'auto', px: { xs: 3, lg: 4 }, pt: 3, pb: 5, minWidth: 0,
                }}>
                    {children}
                </Box>
            </Box>
        </Box>
    );
}
