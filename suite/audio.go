package onvif

import (
	"net/http"
	"strings"

	"github.com/Aiaid/onvif-proxy/internal/config"
	"github.com/Aiaid/onvif-proxy/internal/soap"
)

// The sound of a stream, for recorders that only record sound the camera reports. UniFi Protect looks for an audio
// encoder in the profile. There is one microphone and one encoder: G.711 at 8 kHz, as admin/sound.py makes it.
// Without sound the answers are the empty lists they always were.

func (s *Server) sounding() (streams []*config.Stream) {
	for _, st := range s.dev.Streams {
		if st.Audio {
			streams = append(streams, st)
		}
	}
	return streams
}

func audioSourceConfig(tag string) string {
	return "<tt:" + tag + ` token="asc"><tt:Name>asc</tt:Name><tt:UseCount>1</tt:UseCount>` +
		"<tt:SourceToken>mic</tt:SourceToken></tt:" + tag + ">"
}

func audioEncoderConfig(tag string) string {
	return "<tt:" + tag + ` token="aec"><tt:Name>aec</tt:Name><tt:UseCount>1</tt:UseCount>` +
		"<tt:Encoding>G711</tt:Encoding><tt:Bitrate>64</tt:Bitrate><tt:SampleRate>8</tt:SampleRate>" +
		"<tt:Multicast><tt:Address><tt:Type>IPv4</tt:Type><tt:IPv4Address>0.0.0.0</tt:IPv4Address></tt:Address><tt:Port>0</tt:Port><tt:TTL>1</tt:TTL><tt:AutoStart>false</tt:AutoStart></tt:Multicast>" +
		"<tt:SessionTimeout>PT10S</tt:SessionTimeout></tt:" + tag + ">"
}

// audioSourceNode and audioEncoderNode are the sound's part of a profile. The schema puts each after its video
// counterpart.
func audioSourceNode(st *config.Stream) string {
	if !st.Audio {
		return ""
	}
	return audioSourceConfig("AudioSourceConfiguration")
}

func audioEncoderNode(st *config.Stream) string {
	if !st.Audio {
		return ""
	}
	return audioEncoderConfig("AudioEncoderConfiguration")
}

// handleAudio answers the requests about sound. It reports whether the request was one of those.
func (s *Server) handleAudio(w http.ResponseWriter, req *soap.Request) bool {
	content := ""
	switch req.Action {
	case "GetAudioSources":
		content = `<trt:AudioSources token="mic"><tt:Channels>1</tt:Channels></trt:AudioSources>`
	case "GetAudioSourceConfigurations", "GetCompatibleAudioSourceConfigurations":
		content = strings.ReplaceAll(audioSourceConfig("Configurations"), "tt:Configurations", "trt:Configurations")
	case "GetAudioSourceConfiguration":
		content = strings.ReplaceAll(audioSourceConfig("Configuration"), "tt:Configuration", "trt:Configuration")
	case "GetAudioEncoderConfigurations", "GetCompatibleAudioEncoderConfigurations":
		content = strings.ReplaceAll(audioEncoderConfig("Configurations"), "tt:Configurations", "trt:Configurations")
	case "GetAudioEncoderConfiguration":
		content = strings.ReplaceAll(audioEncoderConfig("Configuration"), "tt:Configuration", "trt:Configuration")
	case "GetAudioEncoderConfigurationOptions":
		content = "<trt:Options><tt:Options><tt:Encoding>G711</tt:Encoding>" +
			"<tt:BitrateList><tt:Items>64</tt:Items></tt:BitrateList>" +
			"<tt:SampleRateList><tt:Items>8</tt:Items></tt:SampleRateList></tt:Options></trt:Options>"
	case "SetAudioEncoderConfiguration":
	default:
		return false
	}
	if len(s.sounding()) == 0 {
		switch req.Action {
		case "GetAudioSources", "GetAudioSourceConfigurations", "GetAudioEncoderConfigurations":
			content = ""
		default:
			return false
		}
	}
	write(w, "<trt:"+req.Action+"Response>"+content+"</trt:"+req.Action+"Response>")
	return true
}
