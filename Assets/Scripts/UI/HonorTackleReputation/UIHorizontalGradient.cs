using System.Collections.Generic;
using UnityEngine;
using UnityEngine.UI;

namespace HonorTackleReputation
{
    /// <summary>
    /// Applies a continuous horizontal linear gradient across the entire Graphic mesh width.
    /// </summary>
    [AddComponentMenu("UI/Effects/UI Horizontal Gradient")]
    [RequireComponent(typeof(Graphic))]
    public class UIHorizontalGradient : BaseMeshEffect
    {
        public Color32 leftColor = new Color32(0x05, 0xE8, 0xFA, 0xFF);
        public Color32 rightColor = new Color32(0xB9, 0xFA, 0x4B, 0xFF);

        private readonly List<UIVertex> _vertices = new List<UIVertex>(256);

        public override void ModifyMesh(VertexHelper vh)
        {
            if (!IsActive() || vh.currentVertCount == 0)
            {
                return;
            }

            _vertices.Clear();
            vh.GetUIVertexStream(_vertices);
            if (_vertices.Count == 0)
            {
                return;
            }

            float minX = _vertices[0].position.x;
            float maxX = minX;
            for (int i = 1; i < _vertices.Count; i++)
            {
                float x = _vertices[i].position.x;
                if (x < minX) minX = x;
                if (x > maxX) maxX = x;
            }

            float width = maxX - minX;
            if (width <= 0.0001f)
            {
                return;
            }

            for (int i = 0; i < _vertices.Count; i++)
            {
                UIVertex v = _vertices[i];
                float t = Mathf.Clamp01((v.position.x - minX) / width);
                Color32 grad = Color32.Lerp(leftColor, rightColor, t);
                v.color = new Color32(
                    (byte)((v.color.r * grad.r) / 255),
                    (byte)((v.color.g * grad.g) / 255),
                    (byte)((v.color.b * grad.b) / 255),
                    (byte)((v.color.a * grad.a) / 255));
                _vertices[i] = v;
            }

            vh.Clear();
            vh.AddUIVertexTriangleStream(_vertices);
        }
    }
}
