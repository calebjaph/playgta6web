//go:build !chiaki

package main

import (
	"github.com/calebjaph/playgta6web/backend/internal/remoteplay"
	"github.com/calebjaph/playgta6web/backend/internal/remoteplay/mock"
)

func newDriver() remoteplay.Driver { return &mock.Driver{} }

func driverName() string { return "mock (libchiaki not linked; build with -tags chiaki)" }
