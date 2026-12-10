import {type ReactNode} from 'react';
import {StyleSheet, Text, View} from 'react-native';
import Svg, {Defs, RadialGradient, Rect, Stop} from 'react-native-svg';

export default function BalanceCard({title,value,detail,compact=false,children}: {
  title:string; value?:number; detail?:string; compact?:boolean; children?:ReactNode;
}) {
  return <View style={[s.card, !compact && s.full]}>
    <View style={s.glow} pointerEvents="none" accessible={false}>
      <Svg width={160} height={160}>
        <Defs><RadialGradient id="creditTone" cx="50%" cy="50%" r="50%">
          <Stop stopColor="#084C68"/><Stop offset="1" stopColor="#0C1A2E"/>
        </RadialGradient></Defs>
        <Rect width={160} height={160} fill="url(#creditTone)"/>
      </Svg>
    </View>
    <Text accessibilityRole="header" style={[s.label,!compact && s.fullLabel]}>{title}</Text>
    {value!==undefined && <Text style={[s.number,!compact && s.fullNumber]}>{value}</Text>}
    {!!detail && <Text style={[s.detail,!compact && s.fullDetail]}>{detail}</Text>}
    {children}
  </View>;
}
const s=StyleSheet.create({
  card:{overflow:'hidden',backgroundColor:'#0C1A2E',padding:18,borderRadius:22,gap:3},
  full:{minHeight:200,paddingHorizontal:22,paddingVertical:26,gap:14,justifyContent:'center'},
  glow:{position:'absolute',top:-46,right:-44},
  label:{color:'#9BD4FF',fontSize:12,lineHeight:16,fontWeight:'500'},fullLabel:{fontSize:16,lineHeight:23},
  number:{color:'#EAF2FA',fontSize:36,lineHeight:40,letterSpacing:-1.4,fontWeight:'800',fontVariant:['tabular-nums']},
  fullNumber:{fontSize:46,lineHeight:54},detail:{color:'#C2DDFA',fontSize:13,lineHeight:16,fontWeight:'400'},
  fullDetail:{fontSize:14,lineHeight:22,fontWeight:'300'},
});
