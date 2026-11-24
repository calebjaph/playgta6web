package input

import (
	"testing"
	"time"
)

func TestGateDropsOldSeqAndRate(t *testing.T) {
	var g Gate
	now := time.Now()
	if !g.Accept(now, 1) || !g.Accept(now, 2) {
		t.Fatal("fresh seq")
	}
	if g.Accept(now, 2) || g.Accept(now, 1) {
		t.Fatal("old seq accepted")
	}
	// Wrapped sequence: uint32 overflow is still newer.
	g.last = 0xffffffff
	if !g.Accept(now, 0) {
		t.Fatal("wrap")
	}
	var flooded Gate
	for i := 0; i < MaxPerSecond; i++ {
		if !flooded.Accept(now, uint32(i+1)) {
			t.Fatalf("packet %d", i)
		}
	}
	if flooded.Accept(now, uint32(MaxPerSecond+1)) {
		t.Fatal("rate limit did not trip")
	}
	if flooded.Accept(now.Add(time.Second+time.Millisecond), uint32(MaxPerSecond+2)) == false {
		t.Fatal("window did not slide")
	}
}

func TestButtonBitsMatchChiaki(t *testing.T) {
	p := Pad{T: "pad", Buttons: 1 << 0, L2: 255, R2: 0, LX: -100}
	c := ToController(p)
	if c.Buttons&(1<<0) == 0 || c.Buttons&(1<<16) == 0 {
		t.Fatalf("buttons %x", c.Buttons)
	}
	if c.Buttons&(1<<17) != 0 {
		t.Fatal("r2 bit set without pressure")
	}
	if c.L2 != 255 || c.LeftX != -100 {
		t.Fatal(c)
	}
	if _, err := DecodePad([]byte(`{"t":"pad","seq":1,"buttons":0,"lx":0,"ly":0,"rx":0,"ry":0,"l2":0,"r2":0}`)); err != nil {
		t.Fatal(err)
	}
}
