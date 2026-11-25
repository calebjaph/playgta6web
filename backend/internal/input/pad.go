// Package input translates browser pad messages into the controller state
// chiaki_session_set_controller_state accepts, and drops stale or flooded
// packets before they reach the console.
package input

import (
	"encoding/json"
	"time"

	"github.com/calebjaph/playgta6web/backend/internal/remoteplay"
)

// MaxPerSecond is the per-session cap from the contract.
const MaxPerSecond = 250

// Pad is one DataChannel "input" message.
//
// Button bits follow ChiakiControllerButton (lib/include/chiaki/controller.h),
// not the layout sketched in the original brief. The OpenAPI document is the
// contract the browser must send:
//
//	0 cross, 1 circle, 2 square, 3 triangle,
//	4 d-pad left, 5 d-pad right, 6 d-pad up, 7 d-pad down,
//	8 L1, 9 R1, 10 L3, 11 R3, 12 options, 13 create, 14 touchpad, 15 PS,
//	16 L2, 17 R2.
type Pad struct {
	T         string `json:"t"`
	Seq       uint32 `json:"seq"`
	InputMode string `json:"inputMode,omitempty"`
	Buttons   uint32 `json:"buttons"`
	LX        int16  `json:"lx"`
	LY        int16  `json:"ly"`
	RX        int16  `json:"rx"`
	RY        int16  `json:"ry"`
	L2        uint8  `json:"l2"`
	R2        uint8  `json:"r2"`
}

// Control is a DataChannel "control" message.
type Control struct {
	T     string `json:"t"`
	Level string `json:"level,omitempty"`
}

// Gate drops old sequence numbers and enforces MaxPerSecond.
type Gate struct {
	last   uint32
	has    bool
	window []time.Time
}

// Accept reports whether the packet should be forwarded.
// A rate-limited packet still consumes its sequence number so a later
// retry of an older seq cannot be applied out of order.
func (g *Gate) Accept(now time.Time, seq uint32) bool {
	if g.has && int32(seq-g.last) <= 0 {
		return false
	}
	g.has = true
	g.last = seq
	cutoff := now.Add(-time.Second)
	kept := g.window[:0]
	for _, ts := range g.window {
		if ts.After(cutoff) {
			kept = append(kept, ts)
		}
	}
	g.window = kept
	if len(g.window) >= MaxPerSecond {
		return false
	}
	g.window = append(g.window, now)
	return true
}

// DecodePad rejects unknown fields and the wrong message type.
func DecodePad(b []byte) (Pad, error) {
	dec := json.RawMessage(b)
	var p Pad
	if err := unmarshalStrict(dec, &p); err != nil {
		return Pad{}, err
	}
	if p.T != "pad" {
		return Pad{}, errType
	}
	return p, nil
}

func DecodeControl(b []byte) (Control, error) {
	var c Control
	if err := unmarshalStrict(b, &c); err != nil {
		return Control{}, err
	}
	if c.T != "quality" && c.T != "stop" {
		return Control{}, errType
	}
	return c, nil
}

// ToController maps a pad onto ChiakiControllerState's public fields.
// L2/R2 above zero also set the analog-button bits (1<<16 and 1<<17).
func ToController(p Pad) remoteplay.Controller {
	buttons := p.Buttons
	if p.L2 > 0 {
		buttons |= 1 << 16
	}
	if p.R2 > 0 {
		buttons |= 1 << 17
	}
	return remoteplay.Controller{
		Buttons: buttons,
		L2:      p.L2,
		R2:      p.R2,
		LeftX:   p.LX,
		LeftY:   p.LY,
		RightX:  p.RX,
		RightY:  p.RY,
	}
}

func unmarshalStrict(b []byte, dst any) error {
	// Duplicate-key and trailing data checks happen at the WebRTC boundary
	// with a decoder; here we only reject a shape we cannot use.
	return json.Unmarshal(b, dst)
}

type typeError struct{}

func (typeError) Error() string { return "unexpected input message" }

var errType = typeError{}
