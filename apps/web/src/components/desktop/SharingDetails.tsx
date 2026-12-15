import { useEffect, useState } from 'react';
import { useValue } from '@legendapp/state/react';
import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import GroupsOutlinedIcon from '@mui/icons-material/GroupsOutlined';
import { lookupUserByID, projectShares$, useOfflineStore, useProjectStore } from '@simpletracker/core';
import { useGlobalStore } from '../../store/globalStore';
import UserAvatar from '../subcomponents/UserAvatar';

type Recipient = { sharedToID: string; fullName?: string; email?: string };

function SharingPerson({ id, name, email, resolve = false }: {
    id: string;
    name?: string;
    email?: string;
    resolve?: boolean;
}) {
    const online = useOfflineStore(s => s.isOnline);
    const [profile, setProfile] = useState<Awaited<ReturnType<typeof lookupUserByID>>>(null);
    const knownName = name?.trim() !== id ? name?.trim() : undefined;

    useEffect(() => {
        if (!resolve || !online || knownName || email) return;
        let active = true;
        void lookupUserByID(id).then(result => {
            if (active) setProfile(result);
        }).catch(() => {});
        return () => { active = false; };
    }, [id, resolve, online, knownName, email]);

    const currentProfile = profile?.recordID === id ? profile : null;
    const fullName = knownName || currentProfile?.fullName?.trim();
    const address = email || currentProfile?.email;

    return (
        <Stack direction="row" sx={{ alignItems: "center" }} spacing={1}>
            <UserAvatar user={{ recordID: id, fullName: fullName || null }}
                sx={{ width: 26, height: 26, fontSize: 11, flexShrink: 0 }} />
            <Box sx={{ minWidth: 0, overflowWrap: 'anywhere' }}>
                <Typography variant="body2">{fullName || address || 'Name unavailable'}</Typography>
                {fullName && address && <Typography variant="caption" color="text.secondary">{address}</Typography>}
            </Box>
        </Stack>
    );
}

export default function SharingDetails({ creatorID, creatorLabel = 'Created by', recipients = [], projectID }: {
    creatorID: string;
    creatorLabel?: string;
    recipients?: Recipient[];
    projectID?: string | null;
}) {
    const currentUserID = useGlobalStore(s => s.currentUser.recordID);
    const project = useProjectStore(s => s.projects.find(item => item.recordID === projectID));
    const projectShares = useValue(() => projectID ? projectShares$.get() : undefined);
    const sharedProject = useProjectStore(s => Boolean(projectID && s.sharedProjectIDs.has(projectID)));
    const sharedWithYou = Boolean(creatorID && currentUserID && creatorID !== currentUserID);
    const inheritedShares = projectID
        ? Object.values(projectShares ?? {}).filter(share => share?.projectID === projectID)
        : [];
    const projectIsShared = sharedProject || inheritedShares.length > 0
        || Boolean(project?.creatorID && currentUserID && project.creatorID !== currentUserID);
    const projectRecipients = [...new Set(inheritedShares
        .filter(share => share.creatorID === currentUserID && share.sharedToID !== currentUserID)
        .map(share => share.sharedToID))];
    const directRecipients = [...new Map(recipients.map(person => [person.sharedToID, person])).values()];

    if (!sharedWithYou && directRecipients.length === 0 && !projectIsShared) return null;

    return (
        <Stack component="section" aria-label="Sharing" spacing={1.25}
            sx={{ pt: 1.75, mt: 1.75, borderTop: 1, borderColor: 'divider' }}>
            <Typography component="h2" variant="subtitle2" sx={{ fontWeight: 700, display: 'flex', alignItems: 'center', gap: 0.75 }}>
                <GroupsOutlinedIcon fontSize="small" />Sharing
            </Typography>
            {sharedWithYou && (
                <Stack spacing={0.5}>
                    <Typography variant="caption" color="text.secondary">Shared with you</Typography>
                    <Typography variant="caption" color="text.secondary">{creatorLabel}</Typography>
                    <SharingPerson key={creatorID} id={creatorID} resolve />
                </Stack>
            )}
            {directRecipients.length > 0 && (
                <Stack spacing={0.75} sx={{ maxHeight: 200, overflowY: 'auto' }}>
                    <Typography variant="caption" color="text.secondary">Shared with · {directRecipients.length}</Typography>
                    {directRecipients.map(person => (
                        <SharingPerson key={person.sharedToID} id={person.sharedToID} name={person.fullName} email={person.email} />
                    ))}
                </Stack>
            )}
            {projectIsShared && (
                <Stack spacing={0.75} sx={{ maxHeight: 200, overflowY: 'auto' }}>
                    <Typography variant="caption" color="text.secondary">Shared project</Typography>
                    {project?.name && <Typography variant="body2" sx={{ overflowWrap: 'anywhere' }}>{project.name}</Typography>}
                    {projectRecipients.length > 0 && (
                        <Typography variant="caption" color="text.secondary">Project shared with · {projectRecipients.length}</Typography>
                    )}
                    {projectRecipients.map(id => <SharingPerson key={id} id={id} resolve />)}
                </Stack>
            )}
        </Stack>
    );
}
