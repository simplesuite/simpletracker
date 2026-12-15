import useMediaQuery from '@mui/material/useMediaQuery';

export const desktopQuery = '@media (min-width: 1024px)';
export const desktopToolbarHeight = 48;
export const desktopToolbarOffset = `calc(${desktopToolbarHeight + 1}px + env(safe-area-inset-top, 0px))`;
export const desktopPaneInset = `calc(${desktopToolbarOffset} + 16px)`;

export function useDesktopLayout() {
    return useMediaQuery(desktopQuery, { noSsr: true });
}
