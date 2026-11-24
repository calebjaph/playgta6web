//go:build chiaki

package main

import (
	"github.com/calebjaph/playgta6web/backend/internal/remoteplay"
	"github.com/calebjaph/playgta6web/backend/internal/remoteplay/chiaki"
)

func newDriver() remoteplay.Driver { return chiaki.New() }

func driverName() string { return "chiaki" }
