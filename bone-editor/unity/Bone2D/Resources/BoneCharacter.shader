// 빌트인 파이프라인과 URP에서 같이 쓴다. Resources에 있어야 빌드에서 빠지지 않는다.
Shader "Bone2D/BoneCharacter"
{
    Properties
    {
        [NoScaleOffset] _MainTex ("Atlas", 2D) = "white" {}
        [HideInInspector] _Src ("Src", Float) = 1
        [HideInInspector] _Dst ("Dst", Float) = 10
        [HideInInspector] _SrcA ("SrcA", Float) = 1
        [HideInInspector] _DstA ("DstA", Float) = 10
        [HideInInspector] _Half ("Half", Float) = 0
        [HideInInspector] _Mask ("Mask", Float) = 15
        [HideInInspector] _Ref ("Ref", Float) = 128
        [HideInInspector] _Comp ("Comp", Float) = 8
        [HideInInspector] _Pass ("Pass", Float) = 0
    }
    SubShader
    {
        Tags { "Queue"="Transparent" "RenderType"="Transparent" "IgnoreProjector"="True" "PreviewType"="Plane" }
        Cull Off
        ZWrite Off
        Blend [_Src] [_Dst], [_SrcA] [_DstA]
        ColorMask [_Mask]
        Stencil { Ref [_Ref] ReadMask 128 WriteMask 128 Comp [_Comp] Pass [_Pass] }
        Pass
        {
            CGPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            #include "UnityCG.cginc"
            sampler2D _MainTex;
            float _Half;
            struct v2f { float4 pos : SV_POSITION; float2 uv : TEXCOORD0; fixed4 color : COLOR; };
            v2f vert(appdata_full v)
            {
                v2f o;
                o.pos = UnityObjectToClipPos(v.vertex);
                o.uv = v.texcoord.xy;
                o.color = v.color;
                #ifndef UNITY_COLORSPACE_GAMMA
                o.color.rgb = GammaToLinearSpace(o.color.rgb);
                #endif
                return o;
            }
            fixed4 frag(v2f i) : SV_Target
            {
                fixed4 c = tex2D(_MainTex, i.uv) * i.color;
                c.rgb *= c.a; // 합성은 모두 알파를 미리 곱한 색으로 계산한다
                #ifndef UNITY_COLORSPACE_GAMMA
                c.rgb *= 1 + _Half * 2.5948; // 리니어에서도 중간 회색이 '바꾸지 않음'이 되게 한다
                #endif
                return c + _Half * (1 - c.a);
            }
            ENDCG
        }
    }
}
