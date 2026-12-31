#pragma once
enum { BINDING=1, UNLOCK=2, MEMBERSHIP=4, MANAGED_HOST=8, FEATURE_COUNT=16 };
static const char *const features[FEATURE_COUNT]={
    [0]="",
    [BINDING]=" binding-v1",
    [BINDING|UNLOCK]=" binding-v1 unlock-v1",
    [BINDING|MEMBERSHIP]=" binding-v1 membership-v1",
    [BINDING|UNLOCK|MEMBERSHIP]=" binding-v1 unlock-v1 membership-v1",
    [BINDING|MEMBERSHIP|MANAGED_HOST]=" binding-v1 membership-v1 managed-host-v1",
    [BINDING|UNLOCK|MEMBERSHIP|MANAGED_HOST]=" binding-v1 unlock-v1 membership-v1 managed-host-v1"
};
